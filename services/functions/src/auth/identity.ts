import { decodeJwt } from 'jose';

import { verifyGuestAccessToken, GuestAccessClaims } from './guestTokens';
import { verifyBearer, AuthUser } from '../util/auth';

export type GuestIdentity = {
  kind: 'guest';
  accountId: string;
  sessionId: string;
  familyId: string;
  token: string;
  claims: GuestAccessClaims;
};

export type UserIdentity = {
  kind: 'user';
  userId: string;
  token: string;
  claims: AuthUser;
};

export type AnyIdentity = GuestIdentity | UserIdentity;

export async function authenticateBearer(authorization?: string): Promise<AnyIdentity | null> {
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice(7);

  // Try Entra (user) first; if that fails, fall back to guest signer
  try {
    const claims = await verifyBearer(`Bearer ${token}`);
    if (claims) {
      return {
        kind: 'user',
        userId: claims.sub,
        token,
        claims,
      } satisfies UserIdentity;
    }
  } catch (err: any) {
    if (process.env.NODE_ENV !== 'production') {
      console.debug('[auth] user token check failed, trying guest', err?.message || err);
      try {
        const decoded = decodeJwt(token);
      } catch (decodeErr: any) {
        console.debug('[auth] failed to decode user token', decodeErr?.message || decodeErr);
      }
    }
  }

  try {
    const guest = await verifyGuestAccessToken(token);
    return {
      kind: 'guest',
      accountId: String(guest.sub),
      sessionId: String((guest as any).sid || ''),
      familyId: String((guest as any).fid || ''),
      token,
      claims: guest,
    } satisfies GuestIdentity;
  } catch (err: any) {
    if (process.env.NODE_ENV !== 'production') {
      console.debug('[auth] guest token verify failed', err?.message || err);
      try {
        const decoded = decodeJwt(token);
      } catch (decodeErr: any) {
        console.debug('[auth] failed to decode guest token', decodeErr?.message || decodeErr);
      }
    }
  }

  return null;
}

export function assertGuest(identity: AnyIdentity | null): GuestIdentity {
  if (!identity || identity.kind !== 'guest') {
    throw new Error('guest identity required');
  }
  return identity;
}

export function assertUser(identity: AnyIdentity | null): UserIdentity {
  if (!identity || identity.kind !== 'user') {
    throw new Error('user identity required');
  }
  return identity;
}
