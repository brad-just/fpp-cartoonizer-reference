import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { findOrderByPrintfulId, replaceOrder, updateOrderStatus } from './db/orders';
import type { OrderDoc } from './db/orders';
import { applyPrintfulSnapshot } from './util/printfulSync';
import { ensureShippoTracking } from './util/shippo';
import { getOrder as fetchPrintfulOrder } from './vendors/printful';

import { checkWebhookAuth } from './util/webhookAuth';

const WEBHOOK_SECRET = (process.env.PRINTFUL_WEBHOOK_SECRET || '').trim() || null;
const WEBHOOK_QUERY_TOKEN = (process.env.PRINTFUL_WEBHOOK_TOKEN || '').trim() || null;

type PrintfulWebhook<T = any> = {
  type: string;
  created: number;
  retries: number;
  store: number;
  data: T;
};

const checkSignature = (req: HttpRequest) =>
  checkWebhookAuth(req, { token: WEBHOOK_QUERY_TOKEN, secret: WEBHOOK_SECRET, signatureHeader: 'x-printful-signature' });

function identifyOrder(data: any): number | string | null {
  if (!data) return null;
  if (data.external_id) return data.external_id;
  if (data.id) return data.id;
  if (data.order_id) return data.order_id;
  return null;
}

function formatExternalId(id: string): string {
  if (!id) return id;
  return id.startsWith('@') ? id : `@${id}`;
}

function resolveLookupKey(order: OrderDoc | null, identifier: number | string | null): number | string | null {
  if (order?.printful?.id) return order.printful.id;
  if (order?.printful?.externalId) return formatExternalId(order.printful.externalId);

  if (typeof identifier === 'number' && Number.isFinite(identifier)) {
    return identifier;
  }

  if (typeof identifier === 'string') {
    const trimmed = identifier.trim();
    if (/^\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
    if (trimmed) {
      return formatExternalId(trimmed);
    }
  }

  return null;
}

async function syncOrderFromPrintful(
  rawSnapshot: any,
  ctx: InvocationContext,
  options: { timelineNote?: string; appendTimeline?: boolean } = {}
): Promise<OrderDoc | null> {
  const identifier = identifyOrder(rawSnapshot);
  if (!identifier) return null;

  const order = await findOrderByPrintfulId(identifier);
  if (!order) {
    ctx.log?.('[printful-webhook] order snapshot but local order missing', identifier);
    return null;
  }

  const lookupKey = resolveLookupKey(order, identifier);
  if (!lookupKey) {
    ctx.log?.('[printful-webhook] unable to resolve lookup key', { identifier, orderId: order.id });
    return null;
  }

  let snapshot: any;
  try {
    snapshot = await fetchPrintfulOrder(lookupKey);
  } catch (err: any) {
    ctx.error?.('[printful-webhook] failed to fetch order from Printful', {
      lookupKey,
      message: err?.message || err,
    });
    return null;
  }

  applyPrintfulSnapshot(
    order,
    snapshot,
    {
      timelineNote: options.timelineNote,
      appendTimeline: options.appendTimeline,
      source: 'printful',
    }
  );

  const saved = await replaceOrder(order);
  return saved;
}

async function handleShipment(payload: any, ctx: InvocationContext, intent: 'shipped' | 'returned'): Promise<boolean> {
  const shipment = payload?.shipment;
  const orderData = payload?.order ?? shipment?.order ?? shipment;
  if (!orderData) return false;

  const carrier = shipment?.carrier ? ` via ${shipment.carrier}` : '';
  const trackingNumber = shipment?.tracking_number ?? shipment?.trackingNumber;
  const tracking = trackingNumber ? ` (#${trackingNumber})` : '';
  const note = intent === 'returned' ? `Package returned${carrier}${tracking}` : `Package shipped${carrier}${tracking}`;

  const updated = await syncOrderFromPrintful(orderData, ctx, {
    appendTimeline: true,
    timelineNote: note,
  });

  if (!updated) return false;

  const tracked = await ensureShippoTracking(updated, ctx);
  if (tracked) {
    await replaceOrder(updated);
  }

  return true;
}


export async function printfulWebhook(req: HttpRequest, ctx: InvocationContext) {
  const signature = checkSignature(req);
  if (!signature.ok) {
    ctx.warn?.('[printful-webhook] rejected request due to signature', {
      reason: signature.reason,
      hasToken: req.query.get('token') ? true : !!req.headers.get('x-webhook-token'),
      hasSecretHeader:
        !!req.headers.get('x-printful-signature') ||
        !!req.headers.get('x-signature') ||
        !!req.headers.get('authorization'),
    });
    return { status: 401, jsonBody: { error: 'invalid_signature', reason: signature.reason } };
  }

  let payload: PrintfulWebhook;
  try {
    payload = (await req.json()) as PrintfulWebhook;
  } catch (err: any) {
    ctx.error?.('[printful-webhook] invalid json', err?.message || err);
    return { status: 400, jsonBody: { error: 'invalid_json' } };
  }

  const orderPayload = (payload.data as any)?.order ?? payload.data;

  switch (payload.type) {
    case 'order_created':
    case 'order_updated':
      await syncOrderFromPrintful(orderPayload, ctx);
      break;
    case 'order_failed':
      await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Order failed at Printful', appendTimeline: true });
      break;
    case 'order_onhold':
    case 'order_put_hold':
      await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Order placed on hold at Printful', appendTimeline: true });
      break;
    case 'order_put_hold_approval':
      await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Printful requested approval for order changes', appendTimeline: true });
      break;
    case 'order_remove_hold':
      await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Order removed from hold by Printful', appendTimeline: true });
      break;
    case 'order_fulfilled':
      await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Order fulfilled by Printful', appendTimeline: true });
      break;
    case 'order_partial':
      await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Order partially fulfilled by Printful', appendTimeline: true });
      break;
    case 'package_shipped':
      await handleShipment(payload.data, ctx, 'shipped');
      break;
    case 'package_returned':
      await handleShipment(payload.data, ctx, 'returned');
      break;
    case 'order_canceled':
      if (!(await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Order canceled by Printful', appendTimeline: true }))) {
        if (orderPayload?.id || orderPayload?.external_id) {
          const local = await findOrderByPrintfulId(orderPayload.id || orderPayload.external_id);
          if (local) {
            await updateOrderStatus(local.accountId, local.id, 'canceled', 'Printful canceled order', 'printful');
          }
        }
      }
      break;
    case 'order_refunded':
      await syncOrderFromPrintful(orderPayload, ctx, { timelineNote: 'Printful refunded order', appendTimeline: true });
      break;
    default:
      ctx.log?.('[printful-webhook] unhandled event', payload.type);
  }

  return { status: 200 };
}

app.http('printful-webhook', {
  route: 'webhooks/printful',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: printfulWebhook,
});
