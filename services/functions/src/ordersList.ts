import { app, type HttpRequest, type InvocationContext, type HttpResponseInit } from '@azure/functions';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { AccountResolutionError, requireAccountId } from './util/headers';
import { decorateOrderForResponse, listOrders } from './db/orders';
import { encodeCursor, decodeCursor } from './util/cursor';

async function handler(req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const limitParam = req.query.get('limit');
    const cursorParam = req.query.get('cursor');
    const limitNumber = limitParam ? Number(limitParam) : NaN;
    const limit = Number.isFinite(limitNumber) ? limitNumber : undefined;
    const cursorDecoded = cursorParam ? decodeCursor<{ token?: string }>(cursorParam) : null;
    const { items, continuation } = await listOrders(accountId, { limit, cursor: cursorDecoded?.token ?? undefined });
    const hydrated = items.map((order) => decorateOrderForResponse(order));
    return {
      status: 200,
      jsonBody: {
        items: hydrated,
        nextCursor: continuation ? encodeCursor({ token: continuation }) : null,
      },
      headers: { 'cache-control': 'no-store' },
    };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      // No account yet — treat as no orders rather than surfacing an auth error to the client.
      return { status: 200, jsonBody: [], headers: { 'cache-control': 'no-store' } };
    }
    ctx.error?.('[orders-list]', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }
}

app.http('orders-list', {
  route: 'orders',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: requireIdentity(handler),
});
