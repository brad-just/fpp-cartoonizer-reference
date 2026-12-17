import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { getOrder, replaceOrder } from './db/orders';
import { parseTrackingResponse } from './util/shippo';

import { checkWebhookAuth } from './util/webhookAuth';

const WEBHOOK_SECRET = (process.env.SHIPPO_WEBHOOK_SECRET || '').trim() || null;
const WEBHOOK_QUERY_TOKEN = (process.env.SHIPPO_WEBHOOK_TOKEN || '').trim() || null;

const verifySignature = (req: HttpRequest) =>
  checkWebhookAuth(req, { token: WEBHOOK_QUERY_TOKEN, secret: WEBHOOK_SECRET, signatureHeader: 'x-shippo-signature' });

type ShippoMetadata = {
  type?: 'shipment' | 'return';
  orderId?: string;
  accountId?: string;
  returnId?: string;
};

function safeParseMetadata(metadata: any): ShippoMetadata {
  if (!metadata) return {};
  if (typeof metadata === 'string') {
    try {
      const parsed = JSON.parse(metadata);
      if (parsed && typeof parsed === 'object') {
        return {
          type: parsed.type ?? parsed.Type ?? parsed.t ?? undefined,
          orderId: parsed.orderId ?? parsed.order_id ?? parsed.o ?? undefined,
          accountId: parsed.accountId ?? parsed.account_id ?? parsed.a ?? undefined,
          returnId: parsed.returnId ?? parsed.return_id ?? parsed.r ?? undefined,
        };
      }
      if (typeof parsed === 'string') {
        metadata = parsed;
      }
    } catch {
      // fall through to parse as query string
    }
    if (typeof metadata === 'string') {
      const params = new URLSearchParams(metadata);
      const orderId = params.get('orderId') ?? params.get('order_id') ?? params.get('o') ?? undefined;
      const accountId = params.get('accountId') ?? params.get('account_id') ?? params.get('a') ?? undefined;
      const type = (params.get('type') ?? params.get('t') ?? undefined) as ShippoMetadata['type'];
      const returnId = params.get('returnId') ?? params.get('return_id') ?? params.get('r') ?? undefined;
      return { orderId, accountId, type, returnId };
    }
  }
  if (typeof metadata === 'object') {
    return {
      type: metadata.type ?? metadata.Type ?? metadata.t ?? undefined,
      orderId: metadata.orderId ?? metadata.order_id ?? metadata.o ?? undefined,
      accountId: metadata.accountId ?? metadata.account_id ?? metadata.a ?? undefined,
      returnId: metadata.returnId ?? metadata.return_id ?? metadata.r ?? undefined,
    };
  }
  return {};
}

export async function shippoWebhook(req: HttpRequest, ctx: InvocationContext) {
  const signature = verifySignature(req);
  if (!signature.ok) {
    ctx.warn?.('[shippo-webhook] invalid signature', signature.reason);
    return { status: 401, jsonBody: { error: 'invalid_signature', reason: signature.reason } };
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch (err: any) {
    ctx.error?.('[shippo-webhook] invalid json', err?.message || err);
    return { status: 400, jsonBody: { error: 'invalid_json' } };
  }

  const data = payload?.data ?? payload;
  const trackingNumber = data?.tracking_number ?? data?.trackingNumber;
  const carrier = data?.carrier ?? data?.carrier_code ?? data?.carrierCode;

  if (!trackingNumber || !carrier) {
    ctx.log?.('[shippo-webhook] missing tracking details');
    return { status: 200 };
  }

  const metadata = safeParseMetadata(data?.metadata);
  if (!metadata.orderId || !metadata.accountId) {
    ctx.log?.('[shippo-webhook] metadata missing order reference', metadata);
    return { status: 200 };
  }

  const order = await getOrder(metadata.accountId, metadata.orderId);
  if (!order) {
    ctx.log?.('[shippo-webhook] order not found', metadata);
    return { status: 200 };
  }

  if (metadata.type === 'return' && metadata.returnId) {
    const ret = order.returns?.find((item) => item.id === metadata.returnId);
    if (!ret) {
      ctx.log?.('[shippo-webhook] return not found', { orderId: order.id, returnId: metadata.returnId });
      return { status: 200 };
    }

    const previousStatus = ret.status;
    const parsed = parseTrackingResponse(data);
    ret.label = ret.label ?? {};
    ret.label.trackingNumber = parsed.shippoData.trackingNumber ?? trackingNumber;
    ret.label.carrier = parsed.shippoData.status ? data?.carrier : ret.label.carrier;
    ret.label.shippoObjectId = parsed.shippoData.objectId ?? ret.label.shippoObjectId;
    ret.updatedAt = new Date().toISOString();

    if (parsed.shippoData.status === 'TRANSIT') {
      ret.status = 'in_transit';
    } else if (parsed.shippoData.status === 'DELIVERED') {
      ret.status = 'received';
    }

    if (!order.timeline) order.timeline = [];
    if (ret.status !== previousStatus) {
      order.timeline.push({
        at: ret.updatedAt,
        state: order.status,
        source: 'system',
        note: `Return update (${ret.id}): ${ret.status}`,
      });
    }

    await replaceOrder(order);
    return { status: 200 };
  }

  const shipment = order.shipments?.find(
    (entry) => entry?.trackingNumber && entry.trackingNumber === trackingNumber
  );
  if (!shipment) {
    ctx.log?.('[shippo-webhook] shipment not found on order', { orderId: order.id, trackingNumber });
    return { status: 200 };
  }

  const previousStatus = shipment.shippo?.status;
  const parsed = parseTrackingResponse(data);
  shipment.shippo = parsed.shippoData;
  if (parsed.estimatedDelivery) {
    shipment.estimatedDelivery = parsed.estimatedDelivery;
  }

  if (!order.timeline) order.timeline = [];
  if (shipment.shippo?.status && shipment.shippo.status !== previousStatus) {
    order.timeline.push({
      at: new Date().toISOString(),
      state: order.status,
      source: 'system',
      note: `Carrier update: ${shipment.shippo.status}`,
    });
  }

  if (shipment.shippo?.status === 'DELIVERED' && previousStatus !== 'DELIVERED') {
    const deliveredAt = shipment.shippo.statusDate ?? new Date().toISOString();
    shipment.deliveredAt = deliveredAt;
    const allDelivered = order.shipments?.every((entry) => entry?.shippo?.status === 'DELIVERED');
    if (allDelivered) {
      order.status = 'delivered';
      order.deliveredAt = deliveredAt;
    }
    order.timeline.push({
      at: deliveredAt,
      state: 'delivered',
      source: 'system',
      note: 'Carrier reported package delivered',
    });
  }

  await replaceOrder(order);

  return { status: 200 };
}

app.http('shippo-webhook', {
  route: 'webhooks/shippo',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: shippoWebhook,
});
