import { randomUUID } from 'crypto';
import { Container } from '@azure/cosmos';
import { getContainers } from '@petapp/common';
import { hashRefreshToken } from '../auth/guestTokens';
import type { LegalDocumentId, LegalAcceptanceRecord } from '../legal/types';

export type SessionStatus = 'active' | 'revoked' | 'expired';

export type CookieConsentCategories = {
  essential: boolean;
  marketing: boolean;
  analytics: boolean;
};

export type CookieAcceptanceRecord = {
  acceptedAt: string;
  version?: string;
  source?: string;
  noticeId?: string;
  captureScreenId?: string;
  contentHash?: string;
  contentSnapshot?: string;
  categories?: CookieConsentCategories;
  acceptedByAccountId?: string;
  acceptedBySessionId?: string;
  acceptedByUserId?: string;
  acceptedIp?: string;
  userAgent?: string;
};

export type SessionDoc = {
  id: string; // sessionId
  accountId: string;
  familyId: string;
  type: 'guest';
  status: SessionStatus;
  refreshTokenHash: string;
  previousRefreshTokenHash?: string;
  refreshVersion: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
  revokedAt?: string;
  revokedReason?: string;
  legal?: Record<LegalDocumentId, LegalAcceptanceRecord>;
  cookiesAcceptedAt?: string;
  cookies?: CookieAcceptanceRecord;
};
let cached: Container | null = null;
const shouldBypassCache = () => process.env.JEST_WORKER_ID != null || process.env.NODE_ENV === 'test';

async function sessions(): Promise<Container> {
  if (shouldBypassCache()) {
    const { sessions } = await getContainers();
    return sessions;
  }
  if (!cached) {
    const { sessions } = await getContainers();
    cached = sessions;
  }
  return cached;
}

export async function createGuestSession(params: {
  accountId: string;
  familyId: string;
  sessionId?: string;
  refreshToken: string;
  refreshVersion: string;
  slidingExpiry: Date;
  absoluteExpiry: Date;
}): Promise<SessionDoc> {
  const now = new Date();
  const doc: SessionDoc = {
    id: params.sessionId || randomUUID(),
    accountId: params.accountId,
    familyId: params.familyId,
    type: 'guest',
    status: 'active',
    refreshTokenHash: hashRefreshToken(params.refreshToken),
    refreshVersion: params.refreshVersion,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    lastUsedAt: now.toISOString(),
    expiresAt: params.slidingExpiry.toISOString(),
    absoluteExpiresAt: params.absoluteExpiry.toISOString(),
  };

  const container = await sessions();
  await container.items.create(doc);
  return doc;
}

export async function getSession(accountId: string, sessionId: string): Promise<SessionDoc | null> {
  const container = await sessions();
  try {
    const { resource } = await container.item(sessionId, accountId).read<SessionDoc>();
    return resource ?? null;
  } catch (err: any) {
    if (err?.code === 404) return null;
    throw err;
  }
}

export async function rotateSessionRefreshToken(params: {
  accountId: string;
  sessionId: string;
  refreshToken: string;
  refreshVersion: string;
  slidingExpiry: Date;
}): Promise<SessionDoc | null> {
  const container = await sessions();
  const session = await getSession(params.accountId, params.sessionId);
  if (!session) return null;

  const previousHash = session.refreshTokenHash;
  const newHash = hashRefreshToken(params.refreshToken);
  const now = new Date();

  await container.item(params.sessionId, params.accountId).patch({
    operations: [
      { op: 'set', path: '/previousRefreshTokenHash', value: previousHash },
      { op: 'set', path: '/refreshTokenHash', value: newHash },
      { op: 'set', path: '/refreshVersion', value: params.refreshVersion },
      { op: 'set', path: '/updatedAt', value: now.toISOString() },
      { op: 'set', path: '/lastUsedAt', value: now.toISOString() },
      { op: 'set', path: '/expiresAt', value: params.slidingExpiry.toISOString() },
    ],
  });

  return {
    ...session,
    previousRefreshTokenHash: previousHash,
    refreshTokenHash: newHash,
    refreshVersion: params.refreshVersion,
    updatedAt: now.toISOString(),
    lastUsedAt: now.toISOString(),
    expiresAt: params.slidingExpiry.toISOString(),
  };
}

export async function setSessionLegalAcceptance(
  accountId: string,
  sessionId: string,
  docId: LegalDocumentId,
  acceptance: LegalAcceptanceRecord
): Promise<SessionDoc | null> {
  if (!accountId || !sessionId) return null;
  const container = await sessions();
  const session = await getSession(accountId, sessionId);
  if (!session) return null;

  const now = new Date().toISOString();
  const currentLegal = session.legal ?? ({} as Record<LegalDocumentId, LegalAcceptanceRecord>);
  const nextLegal: Record<LegalDocumentId, LegalAcceptanceRecord> = {
    ...currentLegal,
    [docId]: acceptance,
  };
  const updated: SessionDoc = {
    ...session,
    legal: nextLegal,
    updatedAt: now,
    lastUsedAt: now,
  };

  await container.item(sessionId, accountId).replace(updated as SessionDoc);
  return updated;
}

export async function setSessionCookiesAcceptance(
  accountId: string,
  sessionId: string,
  record: CookieAcceptanceRecord
): Promise<SessionDoc | null> {
  if (!accountId || !sessionId) return null;
  const container = await sessions();
  const session = await getSession(accountId, sessionId);
  if (!session) return null;

  const now = record.acceptedAt || new Date().toISOString();
  const acceptance: CookieAcceptanceRecord = {
    ...record,
    acceptedAt: now,
    acceptedByAccountId: record.acceptedByAccountId || accountId,
    acceptedBySessionId: record.acceptedBySessionId || sessionId,
  };
  await container.item(sessionId, accountId).patch({
    operations: [
      { op: 'set', path: '/cookiesAcceptedAt', value: now },
      { op: 'set', path: '/cookies', value: acceptance },
      { op: 'set', path: '/updatedAt', value: now },
      { op: 'set', path: '/lastUsedAt', value: now },
    ],
  });

  return {
    ...session,
    cookies: acceptance,
    cookiesAcceptedAt: now,
    updatedAt: now,
    lastUsedAt: now,
  };
}

export async function revokeFamily(accountId: string, familyId: string, reason: string) {
  const container = await sessions();
  const iterator = container.items.query<SessionDoc>({
    query: 'SELECT * FROM c WHERE c.accountId = @a AND c.familyId = @f',
    parameters: [
      { name: '@a', value: accountId },
      { name: '@f', value: familyId },
    ],
  });

  const now = new Date().toISOString();
  for await (const { resources } of iterator.getAsyncIterator()) {
    for (const resource of resources) {
      await container.item(resource.id, accountId).patch({
        operations: [
          { op: 'set', path: '/status', value: 'revoked' },
          { op: 'set', path: '/revokedAt', value: now },
          { op: 'set', path: '/revokedReason', value: reason },
        ],
      });
    }
  }
}
