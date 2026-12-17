import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getCatalog } from '@petapp/common';
import { AccountResolutionError, requireAccountId } from './util/headers';

export async function catalogGet(req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> {
  try {
    await requireAccountId(req);
  } catch (err) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    throw err;
  }
  const products = await getCatalog();
  return { jsonBody: { products }, status: 200, headers: { 'cache-control': 'no-store' } };
}
app.http('shop-catalog', { route: 'shop/catalog', methods: ['GET'], authLevel: 'anonymous', handler: catalogGet });
