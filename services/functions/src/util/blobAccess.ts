import { accountOwnsAssetBlob } from '@petapp/common';

const RETURNS_CONTAINER = process.env.RETURNS_CONTAINER || 'pet-returns';

function sanitizeAccountSegment(accountId: string) {
  const trimmed = (accountId || '').trim();
  const clean = trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || trimmed;
}

function normalizeBlobName(blobName: string) {
  return blobName.replace(/^\/+/, '').replace(/\\+/g, '/');
}

function hasAccountScopedPrefix(accountId: string, blobName: string, container?: string) {
  const safe = sanitizeAccountSegment(accountId);
  const prefixes = [accountId, safe].flatMap((id) => [`${id}/`, `uploads/${id}/`, `${id}-`]);
  if (container === RETURNS_CONTAINER) prefixes.push(`returns/${accountId}/`, `returns/${safe}/`);
  return prefixes.some((prefix) => blobName.startsWith(prefix));
}

/** True when the blob sits under the account's own prefix or is one of its saved assets. */
export async function accountCanAccessBlob(accountId: string, blobName: string, container?: string): Promise<boolean> {
  if (!accountId?.trim() || !blobName?.trim()) return false;
  const normalized = normalizeBlobName(blobName);
  // A dot segment could be collapsed later and escape the prefix checked here.
  if (normalized.split('/').some((segment) => segment === '.' || segment === '..')) return false;
  if (hasAccountScopedPrefix(accountId, normalized, container)) return true;
  return accountOwnsAssetBlob(accountId, blobName).catch(() => false);
}
