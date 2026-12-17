import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getCart } from './db/carts';
import { AccountResolutionError, requireAccountId } from './util/headers';

export async function handler(req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const cart = await getCart(accountId);
    return { status: 200, jsonBody: cart, headers: { 'cache-control': 'no-store' } };
  } catch (e: any) {
    if (e instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    ctx.error('[cartGet]', e);
    return { status: 500, jsonBody: { error: e?.message ?? 'server error' } };
  }
}

app.http('cart-get', { route: 'cart', methods: ['GET'], authLevel: 'anonymous', handler });
