import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId } from './util/headers';
import { getCart, updateCartPricing } from './db/carts';
import { decorateOrderForResponse, getOrder as getOrderDoc, replaceOrder, type OrderDoc } from './db/orders';
import { cancelOrder as cancelPrintfulOrder } from './vendors/printful';

type CancelRequestBody = { orderId?: string };

app.http('checkout-draft-cancel', {
  route: 'checkout/draft/cancel',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: requireIdentity(async (req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity) => {
    const accountId = await requireAccountId(req);
    const cart = await getCart(accountId);

    let body: CancelRequestBody;
    try {
      body = (await req.json()) as CancelRequestBody;
    } catch {
      body = {} as any;
    }

    const requestedOrderId =
      typeof body?.orderId === 'string' && body.orderId.trim().length ? body.orderId.trim() : null;
    const targetOrderId = requestedOrderId || cart.lockedOrderId;

    if (!targetOrderId) {
      return { status: 400, jsonBody: { error: 'order_id_required' } };
    }

    const order = await getOrderDoc(accountId, targetOrderId);
    if (!order) {
      await updateCartPricing(accountId, null, {
        summary: { tax: 0, shipping: 0, discount: 0 },
        lockToOrderId: null,
      });
      return { status: 404, jsonBody: { error: 'order_not_found' } };
    }

    const cancelableStatuses: Array<OrderDoc['status']> = ['payment_pending', 'created'];
    const canCancel = cancelableStatuses.includes(order.status as any) && !order.paymentIntentId;
    if (!canCancel) {
      return { status: 409, jsonBody: { error: 'order_not_cancelable', status: order.status } };
    }

    const cancelTarget =
      order.printful?.id ??
      (order.printful?.externalId ? `@${order.printful.externalId}` : undefined);

    if (cancelTarget !== undefined) {
      try {
        await cancelPrintfulOrder(cancelTarget);
      } catch (err: any) {
        ctx.error?.('[checkout-draft-cancel] printful cancel failed', err?.message || err);
        return { status: 502, jsonBody: { error: 'printful_cancel_failed', detail: err?.message || String(err) } };
      }
    }

    const now = new Date().toISOString();
    order.status = 'canceled';
    order.updatedAt = now;
    order.timeline = [
      ...(order.timeline ?? []),
      { at: now, state: 'canceled', source: 'user', note: 'User canceled before payment.' },
    ];
    const saved = await replaceOrder(order);
    await updateCartPricing(accountId, null, {
      summary: { tax: 0, shipping: 0, discount: 0 },
      lockToOrderId: null,
    });

    const refreshed = await getCart(accountId);
    return {
      status: 200,
      jsonBody: { cancelledOrderId: order.id, order: decorateOrderForResponse(saved), cart: refreshed },
    };
  }),
});
