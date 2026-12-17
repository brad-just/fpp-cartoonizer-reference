import type { HttpRequest } from '@azure/functions';

import { authenticateBearer, type GuestIdentity, type UserIdentity } from '../auth/identity';

export async function resolveGuestIdentity(req: HttpRequest): Promise<GuestIdentity | null> {
  const guestHeader = req.headers.get('x-guest-authorization');
  if (guestHeader?.startsWith('Bearer ')) {
    try {
      const identity = await authenticateBearer(guestHeader);
      if (identity?.kind === 'guest') return identity;
    } catch {
      // ignore and fall through
    }
  }
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    try {
      const identity = await authenticateBearer(authHeader);
      if (identity?.kind === 'guest') return identity;
    } catch {
      // ignore
    }
  }
  return null;
}

export async function resolveUserIdentity(req: HttpRequest): Promise<UserIdentity | null> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    const identity = await authenticateBearer(authHeader);
    return identity?.kind === 'user' ? identity : null;
  } catch {
    return null;
  }
}

export function extractClientMeta(req: HttpRequest): { ip?: string; userAgent?: string } {
  const rawForwarded = req.headers.get('x-forwarded-for') || '';
  const forwarded = rawForwarded.split(',').map((part) => part.trim()).filter(Boolean)[0];
  const ip =
    forwarded ||
    req.headers.get('x-client-ip') ||
    req.headers.get('cf-connecting-ip') ||
    undefined;
  const userAgent = req.headers.get('user-agent') || undefined;
  return { ip, userAgent };
}
