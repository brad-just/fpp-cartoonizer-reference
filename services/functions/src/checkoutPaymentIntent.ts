import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import Stripe from 'stripe';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId } from './util/headers';
import { getCart, setCartPaymentIntent } from './db/carts';

const stripeSecret = process.env.STRIPE_SECRET_KEY;
if (!stripeSecret) {
  console.warn('[checkout] STRIPE_SECRET_KEY not configured; /checkout/payment-intent will fail.');
}

const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: '2024-04-10' as any }) : null;

type CheckoutRequestBody = {
  paymentIntentId?: string;
  customerEmail?: string;
};

function computeAmountCents(cart: Awaited<ReturnType<typeof getCart>>): number {
  const total = cart.summary?.total ?? 0;
  if (total > 0) return Math.round(total);
  const fallback = cart.items.reduce((sum, item) => sum + (item.price || 0) * Math.max(1, item.qty), 0);
  return Math.max(500, Math.round(fallback || 500));
}

async function handle(req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity) {
  if (!stripe) {
    return { status: 500, jsonBody: { error: 'stripe_not_configured' } };
  }

  const accountId = await requireAccountId(req);
  const cart = await getCart(accountId);
  if (!cart.items.length) {
    return { status: 400, jsonBody: { error: 'cart_empty' } };
  }

  const body = (await req.json().catch(() => ({}))) as CheckoutRequestBody;
  const amountCents = computeAmountCents(cart);
  const currency = cart.summary?.currency?.toLowerCase() || 'usd';

  let paymentIntent;
  if (body.paymentIntentId) {
    try {
      const existing = await stripe.paymentIntents.retrieve(body.paymentIntentId);
      if (existing.metadata?.accountId !== accountId) {
        return { status: 403, jsonBody: { error: 'payment_intent_not_authorized' } };
      }
      paymentIntent = await stripe.paymentIntents.update(body.paymentIntentId, {
        amount: amountCents,
        currency,
        payment_method_types: ['card'],
      });
    } catch (err: any) {
      ctx.error?.('[checkout] update payment intent failed', err?.message || err);
      return { status: 400, jsonBody: { error: 'invalid_payment_intent' } };
    }
  } else {
    paymentIntent = await stripe.paymentIntents.create({
      amount: amountCents,
      currency,
      capture_method: 'manual',
      automatic_payment_methods: { enabled: false },
      payment_method_types: ['card'],
      metadata: {
        accountId,
        environment: process.env.NODE_ENV || 'development',
      },
      receipt_email: body.customerEmail,
    });
  }

  await setCartPaymentIntent(accountId, paymentIntent.id);

  return {
    status: 200,
    jsonBody: {
      clientSecret: paymentIntent.client_secret,
      publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || '',
      paymentIntentId: paymentIntent.id,
      currency: paymentIntent.currency,
      amount: paymentIntent.amount,
    },
  };
}

app.http('checkout-payment-intent', {
  route: 'checkout/payment-intent',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: requireIdentity(handle),
});
