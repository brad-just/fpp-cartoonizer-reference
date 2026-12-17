import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';

import { coalesceAccountId } from './util/headers';
import { resolveGuestIdentity } from './legal/context';
import { getSession } from './db/sessions';
import { getAccountLegal } from './db/accountLegal';
import { getCookiesDocument } from './db/legalDocuments';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

app.http('cookies-status-get', {
  route: 'session/cookies',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: cors };
    }

    try {
      const accountId = (await coalesceAccountId(req)).trim();
      const guestIdentity = await resolveGuestIdentity(req);
      const sessionId = accountId && guestIdentity?.sessionId ? guestIdentity.sessionId : null;
      const [session, accountLegal, cookiesDoc] = await Promise.all([
        accountId && sessionId ? getSession(accountId, sessionId) : Promise.resolve(null),
        accountId ? getAccountLegal(accountId).catch(() => null) : Promise.resolve(null),
        getCookiesDocument(),
      ]);
      const acceptedAt =
        accountLegal?.cookies?.acceptedAt ??
        accountLegal?.cookiesAcceptedAt ??
        session?.cookies?.acceptedAt ??
        session?.cookiesAcceptedAt ??
        null;
      const categories = accountLegal?.cookies?.categories ?? session?.cookies?.categories ?? null;

      return {
        status: 200,
        headers: cors,
        jsonBody: {
          acceptedAt,
          categories,
          document: {
            id: cookiesDoc.id,
            title: cookiesDoc.title,
            version: cookiesDoc.version,
            acknowledgementText: cookiesDoc.acknowledgementText,
            descriptionBlocks: cookiesDoc.descriptionBlocks,
            previewBullets: cookiesDoc.previewBullets,
            updatedAt: cookiesDoc.updatedAt,
          },
        },
      };
    } catch (err: any) {
      ctx.error?.('[session/cookies] failed', err?.message || err);
      const status = err?.name === 'AccountResolutionError' ? 401 : 500;
      return {
        status,
        headers: cors,
        jsonBody: { error: status === 401 ? 'account_required' : 'cookies_status_failed' },
      };
    }
  },
});
