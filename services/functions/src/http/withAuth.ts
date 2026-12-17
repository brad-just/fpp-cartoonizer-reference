// services/functions/src/http/withAuth.ts
import { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { authenticateBearer, AnyIdentity, assertGuest, assertUser, GuestIdentity, UserIdentity } from '../auth/identity';

export type AuthedHandler = (req: HttpRequest, ctx: InvocationContext, identity: AnyIdentity) => Promise<HttpResponseInit>;
export type GuestHandler = (req: HttpRequest, ctx: InvocationContext, identity: GuestIdentity) => Promise<HttpResponseInit>;
export type UserHandler = (req: HttpRequest, ctx: InvocationContext, identity: UserIdentity) => Promise<HttpResponseInit>;

async function authenticate(req: HttpRequest, ctx: InvocationContext) {
  try {
    return await authenticateBearer(req.headers.get('authorization') || undefined);
  } catch (err: any) {
    ctx.error?.('[auth] verify failed:', err?.message || String(err));
    throw err;
  }
}

function unauthorized(): HttpResponseInit {
  return { status: 401, jsonBody: { error: 'unauthorized' } };
}

export function requireIdentity(handler: AuthedHandler) {
  return async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    const identity = await authenticate(req, ctx);
    if (!identity) return unauthorized();
    return handler(req, ctx, identity);
  };
}

export function requireGuest(handler: GuestHandler) {
  return requireIdentity((req, ctx, identity) => handler(req, ctx, assertGuest(identity)));
}

export function requireUser(handler: UserHandler) {
  return requireIdentity((req, ctx, identity) => handler(req, ctx, assertUser(identity)));
}

// Back-compat alias (user auth)
export const requireAuth = requireUser;
