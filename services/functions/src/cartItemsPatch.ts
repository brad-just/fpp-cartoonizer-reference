import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { CartLockedError, setQty } from './db/carts';
import { getRouteParam } from './util/http';
import { AccountResolutionError, requireAccountId } from './util/headers';

export async function handler(req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const id = getRouteParam(req, ctx, 'id');
    const { qty } = (await req.json()) as { qty?: number };
    const n = Number(qty);
    if (!id || !Number.isFinite(n) || n < 0) {
      return { status: 400, jsonBody: { error: 'Valid id and non-negative qty required' } };
    }
    const cart = await setQty(accountId, id, n);
    ctx.log('[cartItemsPatch] qty', { accountId, id, qty: n });
    return { status: 200, jsonBody: cart };
  } catch (e: any) {
    if (e instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    if (e instanceof CartLockedError) {
      return { status: 409, jsonBody: { error: 'cart_locked', orderId: e.orderId } };
    }
    ctx.error('[cartItemsPatch]', e);
    return { status: 500, jsonBody: { error: e?.message ?? 'server error' } };
  }
}

app.http('cart-items-patch', { route: 'cart/items/{id}', methods: ['PATCH'], authLevel: 'anonymous', handler });
