import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId } from './util/headers';
import { getRouteParam } from './util/http';
import { decorateOrderForResponse, getOrder as getOrderDoc } from './db/orders';

async function handler(req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity) {
  const accountId = await requireAccountId(req);
  const orderId = getRouteParam(req, ctx, 'orderId');
  if (!orderId) {
    return { status: 400, jsonBody: { error: 'order_id_required' } };
  }

  const order = await getOrderDoc(accountId, orderId);
  if (!order) {
    return { status: 404, jsonBody: { error: 'order_not_found' } };
  }

  return { status: 200, jsonBody: decorateOrderForResponse(order) };
}

app.http('orders-get', {
  route: 'orders/{orderId}',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: requireIdentity(handler),
});
