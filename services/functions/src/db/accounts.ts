import { Container } from '@azure/cosmos';
import { getContainers } from '@petapp/common';

export type AccountDoc = {
  id: string; // userId
  userId: string;
  accountIds: string[];
  defaultAccountId?: string;
  createdAt: string;
  updatedAt: string;
};

let cached: Container | null = null;
async function accounts(): Promise<Container> {
  if (!cached) {
    const { accounts } = await getContainers();
    cached = accounts;
  }
  return cached;
}

export async function listAccountsForUser(userId: string): Promise<AccountDoc | null> {
  const container = await accounts();
  try {
    const { resource } = await container.item(userId, userId).read<AccountDoc>();
    return resource ?? null;
  } catch (err: any) {
    if (err?.code === 404) return null;
    throw err;
  }
}

export async function attachAccountToUser(userId: string, accountId: string): Promise<AccountDoc> {
  const container = await accounts();
  const now = new Date().toISOString();
  const existing = await listAccountsForUser(userId);
  if (!existing) {
    const doc: AccountDoc = {
      id: userId,
      userId,
      accountIds: [accountId],
      defaultAccountId: accountId,
      createdAt: now,
      updatedAt: now,
    };
    await container.items.create(doc);
    return doc;
  }

  if (!existing.accountIds.includes(accountId)) {
    existing.accountIds.push(accountId);
    existing.updatedAt = now;
    existing.defaultAccountId = existing.defaultAccountId || accountId;
    await container.item(existing.id, existing.userId).replace(existing);
  }
  return existing;
}
