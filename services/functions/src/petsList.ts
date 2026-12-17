// services/functions/src/petsList.ts
import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { listPetsByAccountId } from './db/pets';
import { requireAccountIds, AccountResolutionError } from './util/headers';
import { encodeCursor, decodeCursor } from './util/cursor';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

app.http('petsList', {
  route: 'pets/list',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: cors };
    }

    try {
      const accountIds = await requireAccountIds(req);

      const isDev = process.env.NODE_ENV !== 'production';

      const limitParam = req.query.get('limit');
      const cursorParam = req.query.get('cursor');
      const limitNumber = limitParam ? Number(limitParam) : NaN;
      const requestedLimit = Number.isFinite(limitNumber) ? Math.max(1, Math.floor(Number(limitNumber))) : 10;
      const pageLimit = Math.min(requestedLimit, 100);
      const cursorDecoded = cursorParam ? decodeCursor<{ index?: number; token?: string | null }>(cursorParam) : null;

      let accountIndex = cursorDecoded?.index ?? 0;
      if (accountIndex < 0 || accountIndex >= accountIds.length) accountIndex = 0;
      let token: string | null = cursorDecoded?.token ?? null;

      const collected: any[] = [];
      let nextIndex = accountIndex;
      let nextToken: string | null = null;

      while (collected.length < pageLimit && nextIndex < accountIds.length) {
        const remaining = pageLimit - collected.length;
        const accountId = accountIds[nextIndex];
        const { items, continuation } = await listPetsByAccountId(accountId, remaining, token ?? undefined);
        if (items.length) {
          collected.push(...items.map((pet) => ({ ...pet, accountId })));
        }
        if (continuation) {
          nextToken = continuation;
          break;
        }
        nextIndex += 1;
        token = null;
      }

      let nextCursor: string | null = null;
      if (nextToken) {
        nextCursor = encodeCursor({ index: nextIndex, token: nextToken });
      } else if (nextIndex < accountIds.length) {
        nextCursor = encodeCursor({ index: nextIndex, token: null });
      }

      if (isDev) {
        ctx.log?.('[petsList] page', {
          accounts: accountIds.length,
          startIndex: accountIndex,
          endIndex: nextIndex,
          returned: collected.length,
          hasNext: !!nextCursor,
        });
      }
      return {
        status: 200,
        jsonBody: {
          items: collected,
          nextCursor,
        },
        headers: cors,
      };
    } catch (err: any) {
      if (err instanceof AccountResolutionError) {
        return { status: 401, jsonBody: { error: 'unauthorized' }, headers: cors };
      }
      ctx.error?.('[petsList] error', err?.message || err);
      return {
        status: 500,
        jsonBody: { error: 'Failed to list pets', detail: String(err?.message || err) },
        headers: cors,
      };
    }
  },
});
