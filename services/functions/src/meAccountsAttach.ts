import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { requireUser } from './http/withAuth';
import { attachAccountToUser } from './db/accounts';
import { authenticateBearer } from './auth/identity';
import { getSession } from './db/sessions';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

app.http('me-accounts-attach', {
  route: 'me/accounts/attach',
  methods: ['POST', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: cors };

    return requireUser(async (req, ctx, identity) => {
      const guestHeader = req.headers.get('x-guest-authorization') || '';
      if (!guestHeader.startsWith('Bearer ')) {
        return {
          status: 400,
          headers: cors,
          jsonBody: { error: 'guest_token_required' },
        };
      }

      const guestAuth = await authenticateBearer(guestHeader);
      if (!guestAuth || guestAuth.kind !== 'guest') {
        return {
          status: 401,
          headers: cors,
          jsonBody: { error: 'invalid_guest_token' },
        };
      }

      const guestIdentity = guestAuth;

      // Optional: ensure the guest session exists (defensive)
      const existingSession = await getSession(guestIdentity.accountId, guestIdentity.sessionId);
      if (!existingSession) {
        ctx.log?.('[me/accounts/attach] guest session missing');
      }

      const account = await attachAccountToUser(identity.userId, guestIdentity.accountId);

      return {
        status: 200,
        headers: cors,
        jsonBody: {
          userId: identity.userId,
          accountId: guestIdentity.accountId,
          accountIds: account.accountIds,
        },
      };
    })(req, ctx);
  },
});
