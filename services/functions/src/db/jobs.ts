import { getContainers } from '@petapp/common';
import type { JobDoc } from '../types';

export async function putJob(job: JobDoc) {
  const { jobs } = await getContainers();
  const res = await jobs.items.upsert<JobDoc>(job);
  // Bread-crumb log
  const etag =
    (res as any)?.headers?.etag ??
    (res as any)?.item?._response?.headers?.get?.('etag') ??
    '';
  // Keep this short to avoid PII in logs
  console.log('[jobs.put]', { id: job.id, pk: job.accountId, etag });
  return res;
}

export async function getJob(id: string, accountId: string): Promise<JobDoc | null> {
  const { jobs } = await getContainers();

  // Point-read with pk = accountId - only returns job if caller owns it
  try {
    const { resource } = await jobs.item(id, accountId).read<JobDoc>();
    if (resource && resource.accountId === accountId) return resource;
  } catch {}

  return null;
}

/**
 * Get a job if it belongs to any of the provided account IDs.
 * Use this when the caller may have multiple linked accounts.
 */
export async function getJobForAccounts(id: string, accountIds: string[]): Promise<JobDoc | null> {
  if (!accountIds.length) return null;
  const { jobs } = await getContainers();

  // Try point-read for each account ID the caller has access to
  for (const accountId of accountIds) {
    try {
      const { resource } = await jobs.item(id, accountId).read<JobDoc>();
      if (resource && resource.accountId === accountId) return resource;
    } catch {}
  }

  return null;
}

// NOTE: getJobById was removed as it had insecure cross-partition query fallbacks
// that could bypass accountId authorization. Use getJob() or getJobForAccounts() instead,
// which enforce proper ownership validation.

export async function updateJob(job: JobDoc) {
  const { jobs } = await getContainers();
  return jobs.items.upsert<JobDoc>(job);
}
