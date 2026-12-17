import { BlobServiceClient, StorageSharedKeyCredential, generateBlobSASQueryParameters, BlobSASPermissions } from '@azure/storage-blob';

const conn = process.env.STORAGE_CONN!;
const acct = /AccountName=([^;]+)/.exec(conn)?.[1] || '';
const key  = /AccountKey=([^;]+)/.exec(conn)?.[1] || '';
const endpoint = `https://${acct}.blob.core.windows.net`;
const cred = new StorageSharedKeyCredential(acct, key);
// Keep a client around if you need existence checks later.
export const blobService = new BlobServiceClient(endpoint, cred);

export async function makeReadUrl(container: string, blobName: string, minutes = 24 * 60): Promise<string> {
  const now = new Date();
  const ends = new Date(now.getTime() + minutes * 60 * 1000);
  const sas = generateBlobSASQueryParameters(
    {
      containerName: container,
      blobName,
      permissions: BlobSASPermissions.parse('r'),
      startsOn: new Date(now.getTime() - 30 * 1000),
      expiresOn: ends,
      contentType: 'image/png',
    },
    cred
  ).toString();
  return `${endpoint}/${container}/${encodeURIComponent(blobName)}?${sas}`;
}

export async function makeWriteUrl(container: string, blobName: string, options?: { minutes?: number; permissions?: string; contentType?: string }) {
  const now = new Date();
  const minutes = options?.minutes ?? 15;
  const ends = new Date(now.getTime() + minutes * 60 * 1000);
  const perms = BlobSASPermissions.parse(options?.permissions ?? 'cw');
  const sas = generateBlobSASQueryParameters(
    {
      containerName: container,
      blobName,
      permissions: perms,
      startsOn: new Date(now.getTime() - 30 * 1000),
      expiresOn: ends,
      contentType: options?.contentType,
    },
    cred
  ).toString();
  const base = `${endpoint}/${container}/${encodeURIComponent(blobName)}`;
  return {
    sas,
    url: `${base}?${sas}`,
    blobUrl: base,
  };
}

export function extractBlobNameFromUrl(u: string): string {
  // strips query and leading container path; assumes standard Azure URL
  try {
    const url = new URL(u);
    const path = url.pathname.replace(/^\/+/, ''); // container/blob...
    const parts = path.split('/');
    // parts[0] = container; rest is the blob path
    return decodeURIComponent(parts.slice(1).join('/'));
  } catch {
    // fallback: best-effort split on '?' and drop up to first slash
    const noQ = u.split('?')[0];
    return decodeURIComponent(noQ.replace(/^.*?\/([^/]+\/)?/, ''));
  }
}
