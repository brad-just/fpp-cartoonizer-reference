import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { requireUser } from './http/withAuth';
import { listAccountsForUser } from './db/accounts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

app.http('me-accounts-get', {
  route: 'me/accounts',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: cors };
    return requireUser(async (req, ctx, identity) => {
      const existing = await listAccountsForUser(identity.userId);
      return {
        status: 200,
        headers: cors,
        jsonBody: {
          userId: identity.userId,
          accountIds: existing?.accountIds ?? [],
        },
      };
    })(req, ctx);
  },
});
