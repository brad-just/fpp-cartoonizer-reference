import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId, requireAccountIds } from './util/headers';
import { CartLockedError, getCart, updateCartPricing } from './db/carts';
import { ShippingInput, buildPrintfulItems, buildPrintfulRecipient, cartItemsToOrderLineItems, toCents } from './ordersShared';
import { createOrder, decorateOrderForResponse, type OrderDoc } from './db/orders';
import { createOrder as createPrintfulOrder, type PrintfulOrderInput } from './vendors/printful';
import type { LegalAcceptanceMarker } from './legal/types';

type DraftRequestBody = {
  shipping: ShippingInput;
  packingSlip?: {
    email?: string;
    phone?: string;
    message?: string;
    logoUrl?: string;
  };
  metadata?: Record<string, any>;
  contentIpAcceptance?: LegalAcceptanceMarker;
};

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

const isProduction = (process.env.APP_ENV || process.env.NODE_ENV || 'development').toLowerCase() === 'production';

app.http('checkout-draft', {
  route: 'checkout/draft',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: requireIdentity(async (req: HttpRequest, ctx: InvocationContext, identity: AnyIdentity) => {
    const accountId = await requireAccountId(req);
    const cart = await getCart(accountId);

    if (!cart.items.length) {
      return { status: 400, jsonBody: { error: 'cart_empty' } };
    }
    if (cart.lockedOrderId) {
      return { status: 409, jsonBody: { error: 'cart_locked', orderId: cart.lockedOrderId } };
    }

    let payload: DraftRequestBody;
    try {
      payload = (await req.json()) as DraftRequestBody;
    } catch {
      payload = {} as any;
    }

    if (!payload?.shipping) {
      return { status: 400, jsonBody: { error: 'shipping_required' } };
    }

    const contentIpAcceptance = sanitizeAcceptanceMarker(payload.contentIpAcceptance);

    try {
      const orderId = `order-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = new Date().toISOString();

      const lineItems = cartItemsToOrderLineItems(cart.items);
      const printfulItems = await buildPrintfulItems(accountId, lineItems, await requireAccountIds(req));
      const shipping = buildPrintfulRecipient(payload.shipping);

      const printfulInput: PrintfulOrderInput = {
        external_id: orderId,
        recipient: shipping,
        items: printfulItems,
        retail_costs: {
          subtotal: Number((cart.summary?.subtotal ?? 0) / 100),
          tax: Number((cart.summary?.tax ?? 0) / 100),
          shipping: Number((cart.summary?.shipping ?? 0) / 100),
          discount: Number((cart.summary?.discount ?? 0) / 100),
        },
        packing_slip: payload.packingSlip
          ? {
              email: payload.packingSlip.email,
              phone: payload.packingSlip.phone,
              message: payload.packingSlip.message,
              logo_url: payload.packingSlip.logoUrl,
            }
          : undefined,
      };

      const printfulOrder = await createPrintfulOrder(printfulInput, { confirm: false });

      const taxCents = toCents(printfulOrder.costs?.tax);
      const shippingCents = toCents(printfulOrder.costs?.shipping);
      const discountCents = toCents(printfulOrder.costs?.discount);
      const subtotalCents = cart.summary?.subtotal ?? 0;
      const totalCents = Math.max(0, subtotalCents + taxCents + shippingCents - discountCents);

      const orderDoc: OrderDoc = {
        id: orderId,
        accountId,
        userId: identity.kind === 'user' ? identity.userId : undefined,
        paymentIntentId: null,
        paymentCapturedAt: null,
        status: 'payment_pending',
        currency: (cart.summary?.currency || printfulOrder.costs?.currency || 'usd').toUpperCase(),
        totals: {
          subtotal: subtotalCents,
          tax: taxCents,
          shipping: shippingCents,
          discount: discountCents,
          total: totalCents,
        },
        printful: {
          id: printfulOrder.id,
          externalId: printfulOrder.external_id,
          status: printfulOrder.status,
          costs: {
            currency: printfulOrder.costs?.currency,
            subtotal: toCents(printfulOrder.costs?.subtotal),
            shipping: shippingCents,
            tax: taxCents,
            discount: discountCents,
            total: toCents(printfulOrder.costs?.total),
          },
          raw: process.env.NODE_ENV === 'production' ? undefined : printfulOrder,
        },
        shippingAddress: {
          name: shipping.name,
          address1: shipping.address1,
          address2: shipping.address2,
          city: shipping.city,
          stateCode: shipping.state_code,
          countryCode: shipping.country_code,
          zip: shipping.zip,
          phone: shipping.phone,
          email: shipping.email,
          saved: Boolean(payload.shipping.saved),
        },
        lineItems,
        shipments: [],
        returns: [],
        timeline: [{ at: now, state: 'payment_pending', source: 'system', note: 'Draft order created, awaiting payment.' }],
        metadata: payload.metadata ?? null,
        contentIpAcceptance: contentIpAcceptance ?? null,
        createdAt: now,
        updatedAt: now,
        testOrder: !isProduction,
        printfulSyncedAt: now,
      };

      const saved = await createOrder(orderDoc);

      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      await updateCartPricing(
        accountId,
        {
          source: 'estimate',
          expiresAt,
          printfulCost: {
            currency: printfulOrder.costs?.currency,
            subtotal: toCents(printfulOrder.costs?.subtotal),
            shipping: shippingCents,
            tax: taxCents,
            total: toCents(printfulOrder.costs?.total),
          },
        },
        {
          summary: { tax: taxCents, shipping: shippingCents, discount: discountCents, currency: orderDoc.currency },
          lockToOrderId: orderId,
        }
      );

      const updatedCart = await getCart(accountId);

      return {
        status: 200,
        jsonBody: {
          order: decorateOrderForResponse(saved),
          cart: updatedCart,
        },
      };
    } catch (err: any) {
      if (err instanceof CartLockedError) {
        return { status: 409, jsonBody: { error: 'cart_locked', orderId: err.orderId } };
      }
      ctx.error?.('[checkout-draft]', err?.message || err);
      return { status: 502, jsonBody: { error: 'draft_creation_failed', detail: err?.message || String(err) } };
    }
  }),
});
