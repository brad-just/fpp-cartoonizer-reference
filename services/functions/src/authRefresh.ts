import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { verifyGuestRefreshToken, mintGuestTokens, hashRefreshToken } from './auth/guestTokens';
import { getSession, rotateSessionRefreshToken, revokeFamily } from './db/sessions';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization',
};

function unauthorized(message = 'invalid_refresh_token'): HttpResponseInit {
  return { status: 401, headers: cors, jsonBody: { error: message } };
}

app.http('auth-refresh', {
  route: 'auth/refresh',
  methods: ['POST', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: cors };

    const authorization = req.headers.get('authorization') || '';
    if (!authorization.startsWith('Bearer ')) {
      return unauthorized('missing_refresh_token');
    }

    const token = authorization.slice(7);
    try {
      const claims = await verifyGuestRefreshToken(token);
      const accountId = String(claims.sub);
      const sessionId = String((claims as any).sid);
      const familyId = String((claims as any).fid);
      const rotationVersion = String((claims as any).rvr || '');

      const session = await getSession(accountId, sessionId);
      if (!session) {
        return unauthorized('session_not_found');
      }
      if (session.status !== 'active') {
        return unauthorized('session_revoked');
      }

      const now = Date.now();
      if (new Date(session.absoluteExpiresAt).getTime() <= now) {
        await revokeFamily(accountId, familyId, 'absolute_expired');
        return unauthorized('session_expired');
      }

      const tokenHash = hashRefreshToken(token);
      if (session.refreshTokenHash !== tokenHash) {
        if (session.previousRefreshTokenHash && session.previousRefreshTokenHash === tokenHash) {
          // refresh token reuse -> revoke
          await revokeFamily(accountId, familyId, 'refresh_reuse');
        }
        return unauthorized('refresh_mismatch');
      }

      const minted = await mintGuestTokens({
        accountId,
        familyId,
        sessionId,
      });

      await rotateSessionRefreshToken({
        accountId,
        sessionId,
        refreshToken: minted.refreshToken,
        refreshVersion: minted.refreshVersion,
        slidingExpiry: new Date(minted.slidingExpiry * 1000),
      });

      return {
        status: 200,
        headers: cors,
        jsonBody: {
          accountId,
          access_token: minted.accessToken,
          refresh_token: minted.refreshToken,
          expires_in: minted.expiresIn,
          refresh_token_expires_in: minted.absoluteExpiry - minted.issuedAt,
          token_type: 'Bearer',
          session: {
            id: sessionId,
            familyId,
            rotationVersion,
          },
        },
      };
    } catch (err: any) {
      ctx.error?.('[auth/refresh] failed', err?.message || err);
      return unauthorized();
    }
  },
});
