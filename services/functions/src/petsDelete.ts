// services/functions/src/petsDelete.ts
import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { deletePet } from './db/pets';
import { AccountResolutionError, requireAccountIds } from './util/headers';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

app.http('petsDelete', {
  route: 'pets/{id}',
  methods: ['DELETE', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: cors };

    try {
      const url = new URL(req.url);
      const qp = url.searchParams;

      // In v4, req.params is a plain object: { id: string }
      const params = (req as any).params as Record<string, string> | undefined;

      const petId = (params?.id ?? qp.get('id') ?? '').trim();
      if (!petId) {
        return { status: 400, jsonBody: { error: 'id is required' }, headers: cors };
      }

      const accountIds = await requireAccountIds(req);

      for (const accountId of accountIds) {
        const ok = await deletePet(accountId, petId);
        if (ok) {
          return { status: 204, headers: cors };
        }
      }

      return { status: 404, headers: cors };
    } catch (err: any) {
      if (err instanceof AccountResolutionError) {
        return { status: 401, jsonBody: { error: 'unauthorized' }, headers: cors };
      }
      ctx.error?.('[petsDelete] error', err?.message || err);
      return { status: 500, jsonBody: { error: 'Failed to delete pet' }, headers: cors };
    }
  },
});
