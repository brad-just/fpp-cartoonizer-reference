import type { Container } from '@azure/cosmos';
import { randomUUID } from 'crypto';
import { getContainers } from '@petapp/common';

export type ShareLinkDoc = {
  id: string;
  accountId: string;
  jobId: string;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  revokedAt?: string;
};

let cached: Container | null = null;

async function shareLinksContainer(): Promise<Container> {
  if (!cached) {
    const { shareLinks } = await getContainers();
    cached = shareLinks;
  }
  return cached;
}

export async function createShareLink(params: {
  accountId: string;
  jobId: string;
  shareId?: string;
  expiresAt?: string | null;
}): Promise<ShareLinkDoc> {
  const container = await shareLinksContainer();
  const now = new Date().toISOString();
  const id = params.shareId || randomUUID();
  const doc: ShareLinkDoc = {
    id,
    accountId: params.accountId,
    jobId: params.jobId,
    createdAt: now,
    updatedAt: now,
    ...(params.expiresAt ? { expiresAt: params.expiresAt } : {}),
  };
  await container.items.upsert(doc);
  return doc;
}

export async function getShareLink(id: string): Promise<ShareLinkDoc | null> {
  if (!id?.trim()) return null;
  const container = await shareLinksContainer();
  try {
    const { resource } = await container.item(id, id).read<ShareLinkDoc>();
    return resource || null;
  } catch {
    return null;
  }
}
