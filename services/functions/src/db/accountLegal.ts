import type { Container } from '@azure/cosmos';

import { getContainers } from '@petapp/common';
import type { LegalDocumentId, LegalAcceptanceRecord } from '../legal/types';
import type { CookieAcceptanceRecord } from './sessions';

export type AccountLegalDoc = {
  id: string;
  accountId: string;
  createdAt: string;
  updatedAt: string;
  legal?: Record<LegalDocumentId, LegalAcceptanceRecord>;
  cookiesAcceptedAt?: string;
  cookies?: CookieAcceptanceRecord;
};

let cached: Container | null = null;

async function accountLegalContainer(): Promise<Container> {
  if (!cached) {
    const { accountLegal } = await getContainers();
    cached = accountLegal;
  }
  return cached;
}

export async function getAccountLegal(accountId: string): Promise<AccountLegalDoc | null> {
  if (!accountId) return null;
  const container = await accountLegalContainer();
  try {
    const { resource } = await container.item(accountId, accountId).read<AccountLegalDoc>();
    return resource ?? null;
  } catch (err: any) {
    if (err?.code === 404) return null;
    throw err;
  }
}

export async function setAccountLegalAcceptance(
  accountId: string,
  docId: LegalDocumentId,
  acceptance: LegalAcceptanceRecord
): Promise<AccountLegalDoc> {
  if (!accountId) {
    throw new Error('accountId is required for legal acceptance');
  }
  const container = await accountLegalContainer();
  const now = new Date().toISOString();
  const existing = await getAccountLegal(accountId);
  const currentLegal = existing?.legal ?? ({} as Record<LegalDocumentId, LegalAcceptanceRecord>);
  const nextLegal: Record<LegalDocumentId, LegalAcceptanceRecord> = { ...currentLegal, [docId]: acceptance };

  if (existing) {
    const updated: AccountLegalDoc = {
      ...existing,
      updatedAt: now,
      legal: nextLegal,
    };
    await container.items.upsert(updated, { disableAutomaticIdGeneration: true });
    return updated;
  }

  const doc: AccountLegalDoc = {
    id: accountId,
    accountId,
    createdAt: now,
    updatedAt: now,
    legal: nextLegal,
  };
  await container.items.create(doc, { disableAutomaticIdGeneration: true });
  return doc;
}

export async function setAccountCookiesAcceptance(
  accountId: string,
  record: CookieAcceptanceRecord
): Promise<AccountLegalDoc> {
  if (!accountId) {
    throw new Error('accountId is required for cookies acceptance');
  }
  const container = await accountLegalContainer();
  const now = record.acceptedAt || new Date().toISOString();
  const acceptance: CookieAcceptanceRecord = {
    ...record,
    acceptedAt: now,
    acceptedByAccountId: record.acceptedByAccountId || accountId,
  };
  const existing = await getAccountLegal(accountId);

  if (existing) {
    const updated: AccountLegalDoc = {
      ...existing,
      cookiesAcceptedAt: now,
      cookies: acceptance,
      updatedAt: now,
    };
    await container.items.upsert(updated, { disableAutomaticIdGeneration: true });
    return updated;
  }

  const doc: AccountLegalDoc = {
    id: accountId,
    accountId,
    createdAt: now,
    updatedAt: now,
    cookiesAcceptedAt: now,
    cookies: acceptance,
  };
  await container.items.create(doc, { disableAutomaticIdGeneration: true });
  return doc;
}
