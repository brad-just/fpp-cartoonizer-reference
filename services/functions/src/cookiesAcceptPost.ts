import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';

import { requireAccountId } from './util/headers';
import { resolveGuestIdentity, resolveUserIdentity, extractClientMeta } from './legal/context';
import { setSessionCookiesAcceptance, type CookieAcceptanceRecord, type CookieConsentCategories } from './db/sessions';
import { setAccountCookiesAcceptance } from './db/accountLegal';
import { getCookiesDocument } from './db/legalDocuments';
import { createHash } from 'crypto';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

app.http('cookies-accept-post', {
  route: 'session/cookies/accept',
  methods: ['POST', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: cors };
    }

    try {
      const accountId = await requireAccountId(req);
      const guestIdentity = await resolveGuestIdentity(req);
      const userIdentity = await resolveUserIdentity(req);
      const { ip, userAgent } = extractClientMeta(req);
      const sessionId = guestIdentity?.sessionId ?? null;

      const cookiesDoc = await getCookiesDocument();
      const body = (await req.json().catch(() => null)) as
        | { categories?: Partial<CookieConsentCategories> }
        | null;
      const requested =
        body?.categories && typeof body.categories === 'object' ? body.categories : null;
      const categories: CookieConsentCategories = {
        essential: true,
        marketing: requested ? Boolean(requested.marketing) : true,
        analytics: requested ? Boolean(requested.analytics) : true,
      };
      const contentSnapshot = JSON.stringify({
        title: cookiesDoc.title,
        acknowledgementText: cookiesDoc.acknowledgementText,
        descriptionBlocks: cookiesDoc.descriptionBlocks,
        previewBullets: cookiesDoc.previewBullets,
      });
      const contentHash = createHash('sha256').update(contentSnapshot).digest('hex');

      const record: CookieAcceptanceRecord = {
        acceptedAt: new Date().toISOString(),
        version: cookiesDoc.version,
        source: 'cookies-banner-web',
        noticeId: cookiesDoc.id,
        captureScreenId: cookiesDoc.captureScreenId,
        contentHash,
        contentSnapshot,
        categories,
        acceptedByAccountId: accountId,
        acceptedByUserId: userIdentity?.userId,
        acceptedIp: ip,
        userAgent,
      };
      if (sessionId) {
        record.acceptedBySessionId = sessionId;
      }
      const [sessionUpdated] = await Promise.all([
        sessionId ? setSessionCookiesAcceptance(accountId, sessionId, record) : Promise.resolve(null),
        setAccountCookiesAcceptance(accountId, record),
      ]);

      return {
        status: 200,
        headers: cors,
        jsonBody: sessionUpdated
          ? {
              acceptedAt: record.acceptedAt,
              version: record.version,
              noticeId: record.noticeId,
              categories: record.categories,
            }
          : {
              acceptedAt: record.acceptedAt,
              version: record.version,
              noticeId: record.noticeId,
              categories: record.categories,
              sessionStatus: sessionId ? 'not_found' : 'not_available',
            },
      };
    } catch (err: any) {
      ctx.error?.('[session/cookies/accept] failed', err?.message || err);
      const status = err?.name === 'AccountResolutionError' ? 401 : 500;
      return {
        status,
        headers: cors,
        jsonBody: { error: status === 401 ? 'account_required' : 'cookies_accept_failed' },
      };
    }
  },
});
