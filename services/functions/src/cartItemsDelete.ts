import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { CartLockedError, removeItem } from './db/carts';
import { getRouteParam } from './util/http';
import { AccountResolutionError, requireAccountId } from './util/headers';

export async function handler(req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const id = getRouteParam(req, ctx, 'id');
    if (!id) return { status: 400, jsonBody: { error: 'missing id' } };
    const cart = await removeItem(accountId, id);
    ctx.log('[cartItemsDelete] remove', { accountId, id });
    return { status: 200, jsonBody: cart };
  } catch (e: any) {
    if (e instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    if (e instanceof CartLockedError) {
      return { status: 409, jsonBody: { error: 'cart_locked', orderId: e.orderId } };
    }
    ctx.error('[cartItemsDelete]', e);
    return { status: 500, jsonBody: { error: e?.message ?? 'server error' } };
  }
}

app.http('cart-items-delete', { route: 'cart/items/{id}', methods: ['DELETE'], authLevel: 'anonymous', handler });
