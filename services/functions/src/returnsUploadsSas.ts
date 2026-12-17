import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { makeWriteUrl } from '@petapp/common';
import { AccountResolutionError, requireAccountId } from './util/headers';

const RETURNS_CONTAINER = process.env.RETURNS_CONTAINER || 'pet-returns';

function sanitizeAccountSegment(accountId: string) {
  const trimmed = (accountId || '').trim();
  const clean = trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || trimmed || 'guest';
}

function scopedReturnBlobName(accountId: string, requested?: string) {
  const safeAccount = sanitizeAccountSegment(accountId);
  const safeRequested = (requested || '')
    .replace(/\\/g, '/')
    .replace(/\.{2,}/g, '.')
    .replace(/[^a-zA-Z0-9._/-]/g, '_')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
  const segments = safeRequested.split('/').filter(Boolean);
  const leaf = segments.pop() || `return-${Date.now()}`;
  return `${safeAccount}/${leaf}`;
}

export async function returnsUploadsSas(req: HttpRequest, ctx: InvocationContext) {
  try {
    const accountId = await requireAccountId(req);
    const id = (await req.json().catch(() => ({}))) as { blobName?: string; contentType?: string };
    const blobName = scopedReturnBlobName(accountId, id?.blobName);
    const sas = await makeWriteUrl(RETURNS_CONTAINER, blobName, {
      minutes: Number(process.env.RETURNS_UPLOAD_SAS_MINUTES || 15),
      permissions: 'cw',
      contentType: id.contentType ?? 'image/png',
    });
    return { status: 200, jsonBody: { uploadUrl: sas.url, blobUrl: sas.blobUrl, blobName } };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    ctx.error?.('[returnsUploadsSas] error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }
}

app.http('returns-uploads-sas', {
  route: 'returns/uploads/sas',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: returnsUploadsSas,
});
