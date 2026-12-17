import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import Stripe from 'stripe';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId } from './util/headers';
import { getRouteParam } from './util/http';
import { cancelOrder as cancelPrintfulOrder } from './vendors/printful';
import { decorateOrderForResponse, getOrder, replaceOrder, type OrderDoc } from './db/orders';
import { getCart, updateCartPricing } from './db/carts';

const stripeSecret = process.env.STRIPE_SECRET_KEY;
const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: '2024-04-10' as any }) : null;

type RefundResult = {
  status: 'skipped' | 'pending' | 'succeeded' | 'failed' | 'released';
  note?: string;
};

function safeTimelinePush(order: OrderDoc, entry: { at?: string; note?: string; source?: 'system' | 'stripe' | 'printful' | 'user'; state?: string }) {
  order.timeline = [...(order.timeline ?? []), { at: entry.at ?? new Date().toISOString(), state: (entry.state as any) ?? order.status, source: entry.source, note: entry.note }];
}

async function processStripeReversal(order: OrderDoc, ctx: InvocationContext): Promise<RefundResult> {
  if (!stripe) {
    ctx.log?.('[orders-cancel] stripe not configured, skipping refund');
    return { status: 'skipped', note: 'Stripe not configured; refund requires manual follow-up.' };
  }

  if (!order.paymentIntentId) {
    return { status: 'skipped', note: 'No payment intent on file.' };
  }

  order.refunds = order.refunds ?? [];
  const existingSuccess = order.refunds.find((refund) => refund.reason === 'auto_cancel' && refund.status === 'succeeded');
  if (existingSuccess) {
    return { status: 'skipped', note: 'Refund already processed previously.' };
  }
  const existingPending = order.refunds.find((refund) => refund.reason === 'auto_cancel' && refund.status === 'pending');
  if (existingPending) {
    return { status: 'pending', note: 'Refund already in progress.' };
  }

  let paymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.retrieve(order.paymentIntentId, { expand: ['latest_charge'] });
  } catch (err: any) {
    ctx.error?.('[orders-cancel] failed to retrieve payment intent', err?.message || err);
    return { status: 'failed', note: 'Failed to verify payment status with Stripe.' };
  }

  const piStatus = paymentIntent?.status;
  if (piStatus === 'requires_capture' || piStatus === 'processing') {
    try {
      await stripe.paymentIntents.cancel(order.paymentIntentId, { idempotencyKey: `pi_cancel_${order.id}` });
      return { status: 'released', note: 'Payment authorization voided before capture.' };
    } catch (err: any) {
      ctx.error?.('[orders-cancel] failed to cancel payment intent', err?.message || err);
      return { status: 'failed', note: 'Failed to release payment authorization; contact support.' };
    }
  }

  const charge = paymentIntent.latest_charge;
  if (!charge || typeof charge === 'string') {
    return { status: 'skipped', note: 'No captured charge found to refund.' };
  }

  const amountCaptured = charge.amount_captured ?? charge.amount ?? 0;
  const amountRefunded = charge.amount_refunded ?? 0;
  if (amountCaptured <= 0) {
    return { status: 'skipped', note: 'No captured funds to refund.' };
  }
  if (amountRefunded >= amountCaptured) {
    return { status: 'skipped', note: 'Payment already refunded.' };
  }

  const amountToRefund = amountCaptured - amountRefunded;
  try {
    const refund = await stripe.refunds.create(
      { payment_intent: order.paymentIntentId, amount: amountToRefund },
      { idempotencyKey: `refund_${order.id}` }
    );

    const processedAt = refund.created ? new Date(refund.created * 1000).toISOString() : new Date().toISOString();
    const status: 'succeeded' | 'failed' | 'pending' =
      refund.status === 'succeeded' ? 'succeeded' : refund.status === 'failed' ? 'failed' : 'pending';
    const currency = refund.currency ? refund.currency.toUpperCase() : order.currency;

    const refundEntry = {
      id: refund.id,
      amount: refund.amount,
      currency,
      status,
      processedAt,
      reason: 'auto_cancel' as const,
    };

    if (!order.refunds.some((existing) => existing.id === refundEntry.id)) {
      order.refunds.push(refundEntry);
    }

    const amountDisplay = (refund.amount / 100).toFixed(2);
    const note = status === 'succeeded' ? `Refunded ${amountDisplay} ${currency}` : `Refund ${status} for ${amountDisplay} ${currency}`;
    return { status, note };
  } catch (err: any) {
    ctx.error?.('[orders-cancel] stripe refund failed', err?.message || err);
    return { status: 'failed', note: 'Automated refund failed; please refund manually.' };
  }
}

/** A canceled draft can still hold the cart lock, which would block editing and checkout. */
async function releaseCartLock(accountId: string, orderId: string) {
  const cart = await getCart(accountId);
  if (cart.lockedOrderId === orderId) {
    await updateCartPricing(accountId, null, { summary: { tax: 0, shipping: 0, discount: 0 }, lockToOrderId: null });
  }
}

async function handler(req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity) {
  const accountId = await requireAccountId(req);
  const orderId = getRouteParam(req, ctx, 'orderId');
  if (!orderId) {
    return { status: 400, jsonBody: { error: 'order_id_required' } };
  }

  const order = await getOrder(accountId, orderId);
  if (!order) {
    return { status: 404, jsonBody: { error: 'order_not_found' } };
  }

  if (order.status === 'canceled') {
    await releaseCartLock(accountId, order.id);
    // Asking again retries a refund that failed. Only for cancellations made here, after Printful agreed.
    const canceledByUser = order.timeline?.some((entry) => entry.source === 'user' && entry.state === 'canceled');
    const refunded = order.refunds?.some((refund) => refund.status === 'succeeded' || refund.status === 'pending');
    if (canceledByUser && order.paymentIntentId && !refunded) {
      const outcome = await processStripeReversal(order, ctx);
      if (outcome.note) safeTimelinePush(order, { source: 'stripe', state: 'canceled', note: outcome.note });
      return { status: 200, jsonBody: decorateOrderForResponse(await replaceOrder(order)) };
    }
    return { status: 200, jsonBody: decorateOrderForResponse(order) };
  }

  try {
    if (order.printful?.id) {
      await cancelPrintfulOrder(order.printful.id);
    } else if (order.printful?.externalId) {
      await cancelPrintfulOrder(`@${order.printful.externalId}`);
    }
  } catch (err: any) {
    ctx.error?.('[orders-cancel] printful cancel failed', err?.message || err);
    return { status: 502, jsonBody: { error: 'printful_cancel_failed', detail: err?.message || String(err) } };
  }

  const now = new Date().toISOString();
  order.status = 'canceled';
  order.updatedAt = now;
  order.refunds = order.refunds ?? [];
  safeTimelinePush(order, { at: now, source: 'user', state: 'canceled', note: 'User requested order cancellation.' });
  safeTimelinePush(order, { at: now, source: 'printful', state: 'canceled', note: 'Printful confirmed cancellation.' });

  const refundOutcome = await processStripeReversal(order, ctx);
  if (refundOutcome.note) {
    const source: 'stripe' = 'stripe';
    safeTimelinePush(order, { source, state: 'canceled', note: refundOutcome.note });
  }

  const saved = await replaceOrder(order);
  await releaseCartLock(accountId, order.id);
  return { status: 200, jsonBody: decorateOrderForResponse(saved) };
}

app.http('orders-cancel', {
  route: 'orders/{orderId}/cancel',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: requireIdentity(handler),
});
