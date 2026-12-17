import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import {
  BlobSASPermissions,
  SASProtocol,
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
} from '@azure/storage-blob';
import { v4 as uuid } from 'uuid';
import { AccountResolutionError, requireAccountId } from './util/headers';

const CONTAINER = process.env.UPLOADS_CONTAINER || 'pet-images';

function sanitizeAccountSegment(accountId: string) {
  const trimmed = (accountId || '').trim();
  const clean = trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || trimmed || 'guest';
}

// Get account/key either from explicit env or from STORAGE_CONN/AzureWebJobsStorage
function storageCreds() {
  const account = process.env.STORAGE_ACCOUNT;
  const key = process.env.STORAGE_KEY;
  if (account && key) return { account, key };

  const conn = process.env.STORAGE_CONN || process.env.AzureWebJobsStorage || '';
  if (conn) {
    const parts = Object.fromEntries(
      conn.split(';').filter(Boolean).map(kv => {
        const [k, ...rest] = kv.split('=');
        return [k, rest.join('=')];
      })
    ) as any;
    if (parts.AccountName && parts.AccountKey) {
      return { account: parts.AccountName as string, key: parts.AccountKey as string };
    }
  }
  throw new Error('Storage credentials not found. Set STORAGE_ACCOUNT+STORAGE_KEY or STORAGE_CONN.');
}

export async function uploadsSas(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const body = (await req.json()) as { contentType?: string; sizeBytes?: number } | null;
    const contentType = body?.contentType ?? '';
    const sizeBytes = Number(body?.sizeBytes ?? 0);

    if (!/^(image\/jpeg|image\/png)$/i.test(contentType)) {
      return { status: 415, jsonBody: { error: 'unsupported_content_type' } };
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      return { status: 400, jsonBody: { error: 'sizeBytes required' } };
    }
    if (sizeBytes > 15 * 1024 * 1024) {
      return { status: 413, jsonBody: { error: 'file_too_large', maxBytes: 15 * 1024 * 1024 } };
    }

    const { account, key } = storageCreds();
    const cred = new StorageSharedKeyCredential(account, key);

    const ext = contentType.toLowerCase() === 'image/png' ? '.png' : '.jpg';
    const scopedAccount = sanitizeAccountSegment(accountId);
    const blobName = `uploads/${scopedAccount}/${uuid()}${ext}`;

    const now = new Date();
    const expiresOn = new Date(now.getTime() + 15 * 60 * 1000); // 15 min

    const sas = generateBlobSASQueryParameters(
      {
        containerName: CONTAINER,
        blobName,
        permissions: BlobSASPermissions.parse('cw'), // create+write
        protocol: SASProtocol.Https,
        startsOn: now,
        expiresOn,
      },
      cred
    ).toString();

    const putUrl = `https://${account}.blob.core.windows.net/${CONTAINER}/${encodeURIComponent(blobName)}?${sas}`;
    return { jsonBody: { putUrl, blobName, expiresAt: expiresOn.toISOString(), contentType } };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    return { status: 500, jsonBody: { error: 'server_error', message: String(err?.message || err) } };
  }
}

app.http('uploads-sas', {
  route: 'uploads/sas',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: uploadsSas,
});
