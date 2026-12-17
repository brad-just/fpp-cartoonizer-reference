import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { refreshCatalogCache } from '@petapp/common';

const ADMIN_API_KEY = (process.env.ADMIN_API_KEY || '').trim();
const HEADER_NAME = 'x-api-key';

function unauthorized(): HttpResponseInit {
  return {
    status: 401,
    jsonBody: { error: 'unauthorized', message: 'Missing or invalid admin key' },
  };
}

app.http('catalog-refresh', {
  route: 'maintenance/catalog/refresh',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (!ADMIN_API_KEY) {
      ctx.warn?.('[catalog-refresh] ADMIN_API_KEY not configured');
      return {
        status: 501,
        jsonBody: { error: 'not_configured', message: 'ADMIN_API_KEY is not set on this environment' },
      };
    }

    const supplied = (req.headers.get(HEADER_NAME) || '').trim();
    if (!supplied || supplied !== ADMIN_API_KEY) {
      ctx.warn?.('[catalog-refresh] unauthorized attempt');
      return unauthorized();
    }

    try {
      const products = await refreshCatalogCache(true);
      return {
        status: 200,
        jsonBody: {
          refreshed: true,
          productCount: products?.length ?? 0,
          timestamp: new Date().toISOString(),
        },
      };
    } catch (err: any) {
      ctx.error?.('[catalog-refresh] failed', err);
      return {
        status: 500,
        jsonBody: { error: 'refresh_failed', message: err?.message || 'Catalog refresh failed' },
      };
    }
  },
});
