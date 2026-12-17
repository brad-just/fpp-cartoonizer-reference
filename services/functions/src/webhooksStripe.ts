import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import Stripe from 'stripe';
import { findOrderByPaymentIntent, updateOrderStatus } from './db/orders';
import { clearCart } from './db/carts';

const stripeSecret = process.env.STRIPE_SECRET_KEY;
const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: '2024-04-10' as any }) : null;
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';

export async function stripeWebhook(req: HttpRequest, ctx: InvocationContext) {
  if (!stripe) {
    ctx.error?.('[stripe-webhook] Stripe secret not configured');
    return { status: 500 };
  }

  const sig = req.headers.get('stripe-signature');
  const raw = await req.text();
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(raw, sig || '', WEBHOOK_SECRET);
  } catch (err: any) {
    ctx.error('[stripe-webhook] invalid signature', err?.message);
    return { status: 400, jsonBody: { code: 'invalid_signature', message: err?.message || 'invalid' } };
  }

  switch (event.type) {
    case 'payment_intent.succeeded': {
      const pi = event.data.object as Stripe.PaymentIntent;
      const order = await findOrderByPaymentIntent(pi.id);
      if (order) {
        await updateOrderStatus(order.accountId, order.id, 'paid', 'Stripe payment succeeded', 'stripe');
        await clearCart(order.accountId).catch(() => {});
      } else {
        ctx.log?.('[stripe-webhook] payment succeeded but order missing', pi.id);
      }
      break;
    }
    case 'payment_intent.payment_failed': {
      const pi = event.data.object as Stripe.PaymentIntent;
      const order = await findOrderByPaymentIntent(pi.id);
      if (order) {
        await updateOrderStatus(order.accountId, order.id, 'failed', 'Stripe payment failed', 'stripe');
      }
      break;
    }
    case 'charge.refunded': {
      const charge = event.data.object as Stripe.Charge;
      // `refunded` is true only once the whole charge is refunded; a partial refund leaves the order alone.
      const fullyRefunded = charge.refunded || (charge.amount_captured > 0 && charge.amount_refunded >= charge.amount_captured);
      if (fullyRefunded && charge.payment_intent) {
        const order = await findOrderByPaymentIntent(String(charge.payment_intent));
        if (order) {
          await updateOrderStatus(order.accountId, order.id, 'canceled', 'Payment refunded', 'stripe');
        }
      }
      break;
    }
    default:
      ctx.log('[stripe-webhook] unhandled event', event.type);
  }

  return { status: 200 };
}
app.http('stripe-webhook', { route: 'webhooks/stripe', methods: ['POST'], authLevel: 'anonymous', handler: stripeWebhook });
