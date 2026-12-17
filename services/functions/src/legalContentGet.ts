import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';

import { requireAccountId } from './util/headers';
import { composeLegalDocumentResponse } from './legal/service';
import { resolveGuestIdentity } from './legal/context';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

app.http('legal-content-get', {
  route: 'legal/content',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: cors };
    }

    try {
      const accountId = await requireAccountId(req);
      const guestIdentity = await resolveGuestIdentity(req);
      const documents = await composeLegalDocumentResponse(accountId, guestIdentity?.sessionId);

      return {
        status: 200,
        headers: cors,
        jsonBody: { documents },
      };
    } catch (err: any) {
      ctx.error?.('[legal/content] failed', err?.message || err);
      const status = err?.name === 'AccountResolutionError' ? 401 : 500;
      return {
        status,
        headers: cors,
        jsonBody: { error: status === 401 ? 'account_required' : 'legal_content_failed' },
      };
    }
  },
});
