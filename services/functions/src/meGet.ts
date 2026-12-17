// services/functions/src/meGet.ts
import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { requireAuth } from './http/withAuth';

export async function meHandler(req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> {
  // If we reached here, token is valid
  // 'user' is injected by the wrapper; pass through via closure
  return { jsonBody: { ok: true } };
}

app.http('me-get', {
  methods: ['GET'],
  authLevel: 'anonymous', // we do bearer validation ourselves
  handler: requireAuth(async (req, ctx, user) => {
    // Example: echo identity
    return {
      status: 200,
      jsonBody: {
        sub: user.claims.sub,
        email: user.claims.email,
        name: user.claims.name,
        policy: user.claims.tfp
      }
    };
  })
});
