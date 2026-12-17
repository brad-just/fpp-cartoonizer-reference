// services/functions/src/util/headers.ts
import { type HttpRequest } from '@azure/functions';
import { authenticateBearer } from '../auth/identity';
import { listAccountsForUser } from '../db/accounts';

export class AccountResolutionError extends Error {
  constructor(message = 'accountId not resolved') {
    super(message);
    this.name = 'AccountResolutionError';
  }
}

function normalizeAccountIds(doc: Awaited<ReturnType<typeof listAccountsForUser>> | null | undefined): string[] {
  const set = new Set<string>();
  const data = doc ?? null;
  for (const id of data?.accountIds ?? []) {
    if (id?.trim()) set.add(id.trim());
  }
  if (data?.defaultAccountId?.trim()) set.add(data.defaultAccountId.trim());
  return Array.from(set);
}

async function accountIdsForUser(userId: string, explicit?: string | null): Promise<string[]> {
  const doc = await listAccountsForUser(userId);
  const ids = normalizeAccountIds(doc);
  if (explicit) {
    const trimmed = explicit.trim();
    return ids.includes(trimmed) ? [trimmed] : [];
  }
  return ids;
}

async function accountFromUser(userId: string, explicit?: string | null): Promise<string> {
  const ids = await accountIdsForUser(userId, explicit);
  return ids[0] ?? '';
}

export async function coalesceAccountId(req: HttpRequest): Promise<string> {
  const url = new URL(req.url);
  const queryAccount = url.searchParams.get('accountId');

  const authz = req.headers.get('authorization');
  if (authz) {
    const identity = await authenticateBearer(authz);
    if (identity?.kind === 'guest') {
      return identity.accountId;
    }
    if (identity?.kind === 'user') {
      return await accountFromUser(identity.userId, queryAccount);
    }
  }

  const guestAuth = req.headers.get('x-guest-authorization');
  if (guestAuth) {
    const identity = await authenticateBearer(guestAuth);
    if (identity?.kind === 'guest') {
      return identity.accountId;
    }
  }

  return '';
}

export async function coalesceAccountIds(req: HttpRequest): Promise<string[]> {
  const url = new URL(req.url);
  const queryAccount = url.searchParams.get('accountId');

  const authz = req.headers.get('authorization');
  if (authz) {
    const identity = await authenticateBearer(authz);
    if (identity?.kind === 'guest') {
      return [identity.accountId];
    }
    if (identity?.kind === 'user') {
      return await accountIdsForUser(identity.userId, queryAccount);
    }
  }

  const guestAuth = req.headers.get('x-guest-authorization');
  if (guestAuth) {
    const identity = await authenticateBearer(guestAuth);
    if (identity?.kind === 'guest') {
      return [identity.accountId];
    }
  }

  return [];
}

export async function requireAccountId(req: HttpRequest): Promise<string> {
  const accountId = (await coalesceAccountId(req)).trim();
  if (!accountId) {
    throw new AccountResolutionError();
  }
  return accountId;
}

export async function requireAccountIds(req: HttpRequest): Promise<string[]> {
  const ids = (await coalesceAccountIds(req)).map((id) => id.trim()).filter(Boolean);
  if (!ids.length) {
    throw new AccountResolutionError();
  }
  return ids;
}
