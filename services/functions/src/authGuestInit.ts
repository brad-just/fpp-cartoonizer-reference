import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { mintGuestTokens } from './auth/guestTokens';
import { createGuestSession } from './db/sessions';
import { clientIp, enforceLimits, limitFromEnv } from './util/rateLimit';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization',
};

app.http('auth-guest-init', {
  route: 'auth/guest/init',
  methods: ['POST', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: cors };
    }

    const refused = await enforceLimits([
      { key: `guest:ip:${clientIp(req)}`, max: limitFromEnv('LIMIT_GUEST_TOKENS_PER_IP_HOUR', 20), windowSeconds: 60 * 60 },
    ]);
    if (refused) return { ...refused, headers: { ...cors, ...(refused.headers as Record<string, string>) } };

    try {
      const minted = await mintGuestTokens();
      await createGuestSession({
        accountId: minted.accountId,
        familyId: minted.familyId,
        sessionId: minted.sessionId,
        refreshToken: minted.refreshToken,
        refreshVersion: minted.refreshVersion,
        slidingExpiry: new Date(minted.slidingExpiry * 1000),
        absoluteExpiry: new Date(minted.absoluteExpiry * 1000),
      });

      return {
        status: 200,
        headers: cors,
        jsonBody: {
          accountId: minted.accountId,
          access_token: minted.accessToken,
          refresh_token: minted.refreshToken,
          expires_in: minted.expiresIn,
          refresh_token_expires_in: minted.absoluteExpiry - minted.issuedAt,
          token_type: 'Bearer',
        },
      };
    } catch (err: any) {
      ctx.error?.('[auth/guest/init] failed', err?.message || err);
      return {
        status: 500,
        headers: cors,
        jsonBody: { error: 'guest_init_failed' },
      };
    }
  },
});
