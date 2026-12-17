import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import Stripe from 'stripe';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId } from './util/headers';
import { clearCart, getCart } from './db/carts';
import { decorateOrderForResponse, getOrder as getOrderDoc, normalizePrintfulShipment, replaceOrder } from './db/orders';
import { confirmOrder as confirmPrintfulOrder } from './vendors/printful';
import { toCents } from './ordersShared';
import type { LegalAcceptanceMarker } from './legal/types';

const stripeSecret = process.env.STRIPE_SECRET_KEY;
const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: '2024-04-10' as any }) : null;

type CreateOrderRequest = {
  paymentIntentId: string;
  orderId?: string;
  contentIpAcceptance?: LegalAcceptanceMarker;
};

const envName = (process.env.APP_ENV || process.env.NODE_ENV || 'development').toLowerCase();
const isProduction = envName === 'production' || envName === 'prod';
const autoConfirm = process.env.PRINTFUL_AUTO_CONFIRM?.toLowerCase() === 'true';

async function handler(req: HttpRequest, ctx: InvocationContext, identity: AnyIdentity) {
  if (!stripe) {
    return { status: 500, jsonBody: { error: 'stripe_not_configured' } };
  }

  let body: CreateOrderRequest;
  try {
    body = (await req.json()) as CreateOrderRequest;
  } catch {
    body = {} as any;
  }

  if (!body?.paymentIntentId) {
    return { status: 400, jsonBody: { error: 'payment_intent_required' } };
  }

  const normalizedOrderId =
    typeof body?.orderId === 'string' && body.orderId.trim().length ? body.orderId.trim() : null;
  // Only a checkout draft carries the final shipping and tax, so payment requires one.
  if (!normalizedOrderId) {
    return { status: 400, jsonBody: { error: 'order_id_required' } };
  }

  const accountId = await requireAccountId(req);
  const cart = await getCart(accountId);
  if (cart.lockedOrderId !== normalizedOrderId) {
    return { status: 409, jsonBody: { error: 'cart_locked', orderId: cart.lockedOrderId } };
  }

  const paymentIntent = await stripe.paymentIntents.retrieve(body.paymentIntentId);
  if (!paymentIntent) {
    return { status: 400, jsonBody: { error: 'payment_intent_not_found' } };
  }
  if (!['succeeded', 'requires_capture', 'processing'].includes(paymentIntent.status)) {
    return { status: 400, jsonBody: { error: 'payment_not_complete', status: paymentIntent.status } };
  }
  const metadataAccountId = typeof paymentIntent.metadata?.accountId === 'string' ? paymentIntent.metadata.accountId : null;
  if (metadataAccountId !== accountId) {
    return { status: 403, jsonBody: { error: 'payment_intent_not_authorized' } };
  }
  if (cart.paymentIntentId && cart.paymentIntentId !== paymentIntent.id) {
    return {
      status: 409,
      jsonBody: { error: 'payment_intent_mismatch', expected: cart.paymentIntentId, actual: paymentIntent.id },
    };
  }

  // Confirming sends the order to fulfillment, so only server config can turn it on.
  const shouldConfirm = autoConfirm && isProduction;
  const normalizedAcceptance = sanitizeAcceptanceMarker(body.contentIpAcceptance);

  const draftOrder = await getOrderDoc(accountId, normalizedOrderId);
  if (!draftOrder) {
    return { status: 404, jsonBody: { error: 'order_not_found' } };
  }
  if (draftOrder.paymentIntentId) {
    return { status: 409, jsonBody: { error: 'order_already_paid' } };
  }
  // A Printful update on the unconfirmed draft moves it to `created`; it is still unpaid.
  if (draftOrder.status !== 'payment_pending' && draftOrder.status !== 'created') {
    return { status: 409, jsonBody: { error: 'order_not_payable', status: draftOrder.status } };
  }

  const expectedAmount = draftOrder.totals?.total ?? 0;
  if (expectedAmount > 0 && paymentIntent.amount < expectedAmount) {
    return {
      status: 400,
      jsonBody: { error: 'payment_amount_mismatch', expected: expectedAmount, actual: paymentIntent.amount },
    };
  }

  let paymentCapturedAt: string | undefined;
  try {
    // Take the draft total even if the cart grew while the draft was being made.
    await stripe.paymentIntents.capture(paymentIntent.id, expectedAmount > 0 ? { amount_to_capture: expectedAmount } : undefined);
    paymentCapturedAt = new Date().toISOString();
  } catch (captureErr: any) {
    ctx.error?.('[orders] payment capture failed', captureErr?.message || captureErr);
    return { status: 502, jsonBody: { error: 'payment_capture_failed', detail: captureErr?.message || String(captureErr) } };
  }

  const timeline = [...(draftOrder.timeline ?? [])];
  timeline.push({
    at: paymentCapturedAt,
    state: 'paid',
    source: 'stripe',
    note: 'Payment captured via Stripe.',
  });

  let confirmed = false;
  if (shouldConfirm && draftOrder.printful) {
    const confirmTarget =
      draftOrder.printful.id ??
      (draftOrder.printful.externalId ? `@${draftOrder.printful.externalId}` : undefined);

    if (confirmTarget !== undefined) {
      try {
        const confirmedOrder = await confirmPrintfulOrder(confirmTarget);
        draftOrder.printful.status = confirmedOrder.status;
        draftOrder.printful.costs = {
          currency: confirmedOrder.costs?.currency,
          subtotal: toCents(confirmedOrder.costs?.subtotal),
          shipping: toCents(confirmedOrder.costs?.shipping),
          tax: toCents(confirmedOrder.costs?.tax),
          discount: toCents(confirmedOrder.costs?.discount),
          total: toCents(confirmedOrder.costs?.total),
        };
        draftOrder.printful.raw = process.env.NODE_ENV === 'production' ? undefined : confirmedOrder;
        draftOrder.shipments = (confirmedOrder.shipments || []).map((shipment) => normalizePrintfulShipment(shipment));
        draftOrder.printfulSyncedAt = new Date().toISOString();
        timeline.push({
          at: draftOrder.printfulSyncedAt,
          state: 'submitted',
          source: 'printful',
          note: `Printful status: ${confirmedOrder.status}`,
        });
        confirmed = true;
      } catch (err: any) {
        ctx.error?.('[orders] printful confirm failed', err?.message || err);
        try {
          await stripe.refunds.create(
            // No amount: refunds whatever was captured.
            { payment_intent: paymentIntent.id },
            { idempotencyKey: `confirm_refund_${paymentIntent.id}` }
          );
        } catch (refundErr: any) {
          ctx.error?.('[orders] confirm refund failed', refundErr?.message || refundErr);
        }
        return { status: 502, jsonBody: { error: 'printful_confirm_failed', detail: err?.message || String(err) } };
      }
    }
  }

  draftOrder.paymentIntentId = paymentIntent.id;
  draftOrder.paymentCapturedAt = paymentCapturedAt;
  draftOrder.status = confirmed ? 'submitted' : 'paid';
  draftOrder.timeline = timeline;

  if (normalizedAcceptance) {
    draftOrder.contentIpAcceptance = normalizedAcceptance;
  }
  const saved = await replaceOrder(draftOrder);
  await clearCart(accountId);

  return { status: 201, jsonBody: decorateOrderForResponse(saved) };
}

function sanitizeAcceptanceMarker(value: any): LegalAcceptanceMarker | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const documentId = typeof value.documentId === 'string' ? value.documentId : undefined;
  const version = typeof value.version === 'string' ? value.version : undefined;
  if (!documentId || !version) return undefined;
  const marker: LegalAcceptanceMarker = { documentId: documentId as any, version };
  if (typeof value.acceptedAt === 'string') marker.acceptedAt = value.acceptedAt;
  if (value.scope === 'account' || value.scope === 'session') marker.scope = value.scope;
  return marker;
}

app.http('orders-post', {
  route: 'orders',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: requireIdentity(handler),
});
