import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { requireAccountId } from './util/headers';
import { getRouteParam } from './util/http';
import { decorateOrderForResponse, setOrderShippingSaved } from './db/orders';

async function handler(req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity) {
  const accountId = await requireAccountId(req);
  const orderId = getRouteParam(req, ctx, 'orderId');
  if (!orderId) {
    return { status: 400, jsonBody: { error: 'order_id_required' } };
  }

  let saved = true;
  if (req.method === 'DELETE') {
    saved = false;
  } else {
    try {
      const body = (await req.json()) as { saved?: boolean } | undefined;
      if (body && typeof body.saved === 'boolean') {
        saved = body.saved;
      }
    } catch {
      // no body → default to true
    }
  }

  try {
    const order = await setOrderShippingSaved(accountId, orderId, saved);
    return { status: 200, jsonBody: decorateOrderForResponse(order) };
  } catch (err: any) {
    if (err?.message === 'order_not_found') {
      return { status: 404, jsonBody: { error: 'order_not_found' } };
    }
    return {
      status: 500,
      jsonBody: { error: 'shipping_saved_update_failed', detail: err?.message || String(err) },
    };
  }
}

app.http('orders-shipping-saved', {
  route: 'orders/{orderId}/shipping-saved',
  methods: ['POST', 'PATCH', 'DELETE'],
  authLevel: 'anonymous',
  handler: requireIdentity(handler),
});
