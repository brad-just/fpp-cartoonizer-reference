// services/functions/src/imagesGet.ts
import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import {
  BlobServiceClient,
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
  BlobSASPermissions,
  SASProtocol,
} from '@azure/storage-blob';
import { AccountResolutionError, requireAccountId } from './util/headers';
import { accountCanAccessBlob } from './util/blobAccess';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
  // Expose redirect target so web clients can read the SAS Location header
  'Access-Control-Expose-Headers': 'Location',
};

const ASSETS_CONTAINER = process.env.ASSETS_CONTAINER || process.env.BLOB_CONTAINER || 'pet-assets';
const UPLOADS_CONTAINER = process.env.UPLOADS_CONTAINER || 'pet-images';
const RETURNS_CONTAINER = process.env.RETURNS_CONTAINER || 'pet-returns';
const MOCKUPS_CONTAINER = process.env.MOCKUP_CONTAINER || process.env.MOCKUP_ASSETS_CONTAINER || 'mockups';
const COMMENTS_CONTAINER = process.env.COMMENTS_IMAGES_CONTAINER || 'comment-images';
const ARTICLES_CONTAINER = process.env.ARTICLES_IMAGES_CONTAINER || process.env.ARTICLE_IMAGES_CONTAINER || 'article-images';
const ALLOWED_CONTAINERS = [
  ASSETS_CONTAINER,
  UPLOADS_CONTAINER,
  RETURNS_CONTAINER,
  MOCKUPS_CONTAINER,
  COMMENTS_CONTAINER,
  ARTICLES_CONTAINER,
].filter(Boolean);

function normalizeContainer(input?: string | null): string {
  if (!input) return ASSETS_CONTAINER;
  const lowered = input.toLowerCase();
  const match = ALLOWED_CONTAINERS.find((value) => value.toLowerCase() === lowered);
  return match ?? ASSETS_CONTAINER;
}

class ForbiddenBlobAccess extends Error {
  constructor() {
    super('forbidden_blob');
  }
}

async function ensureBlobAccess(accountId: string, blobName: string, container: string) {
  if (container === COMMENTS_CONTAINER || container === ARTICLES_CONTAINER) {
    return;
  }

  if (await accountCanAccessBlob(accountId, blobName, container)) {
    return;
  }

  throw new ForbiddenBlobAccess();
}

function firstNonEmpty(...vals: Array<string | null | undefined>) {
  for (const v of vals) if (typeof v === 'string' && v.trim()) return v.trim();
  return undefined;
}

function parseStorageConnString(conn: string): { account: string; key: string; url: string } {
  const map: Record<string, string> = {};
  for (const part of conn.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) map[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  const account = map['accountname'];
  const key = map['accountkey'];
  const endpoint = map['blobendpoint'] || (account ? `https://${account}.blob.core.windows.net` : undefined);
  if (!account || !key || !endpoint) throw new Error('Invalid STORAGE_CONN; need AccountName, AccountKey (and BlobEndpoint or inferable).');
  return { account, key, url: endpoint };
}

function getBlobService() {
  const conn = process.env.STORAGE_CONN;
  if (conn) {
    const { account, key, url } = parseStorageConnString(conn);
    const cred = new StorageSharedKeyCredential(account, key);
    return new BlobServiceClient(url, cred);
  }

  const account = process.env.STORAGE_ACCOUNT;
  const key = process.env.STORAGE_KEY;
  if (!account || !key) throw new Error('Set STORAGE_CONN or STORAGE_ACCOUNT/STORAGE_KEY');
  const cred = new StorageSharedKeyCredential(account, key);
  const url = `https://${account}.blob.core.windows.net`;
  return new BlobServiceClient(url, cred);
}

app.http('imagesGet', {
  route: 'images',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: cors };

    try {
      let accountId: string;
      try {
        accountId = await requireAccountId(req);
      } catch (err) {
        if (err instanceof AccountResolutionError) {
          return { status: 401, jsonBody: { error: 'unauthorized' }, headers: cors };
        }
        throw err;
      }
      const url = new URL(req.url);
      const qp = url.searchParams;
      const wantsJson = qp.get('resolve') === '1' || qp.get('resolve') === 'true' || (req.headers.get('accept') || '').includes('application/json');

      const blobName = firstNonEmpty(qp.get('blob'));
      if (!blobName) {
        return { status: 400, jsonBody: { error: 'blob is required' }, headers: cors };
      }

      const requestedContainer = firstNonEmpty(qp.get('container'), qp.get('c'));
      const container = normalizeContainer(requestedContainer);


      try {
        await ensureBlobAccess(accountId, blobName, container);
      } catch (err) {
        if (err instanceof ForbiddenBlobAccess) {
          return { status: 404, jsonBody: { error: 'not_found' }, headers: cors };
        }
        throw err;
      }

      const svc = getBlobService();
      const containerClient = svc.getContainerClient(container);
      const blobClient = containerClient.getBlobClient(blobName); // DO NOT split on '/': 'renders/...' is a prefix inside the container

      const now = Date.now();
      const startsOn = new Date(now - 60_000);         // backdate 1min to avoid clock skew
      const expiresOn = new Date(now + 24 * 60 * 60 * 1000); // 24h

      // Use the same credential we created for the service client
      const sharedCred = (svc as any).credential as StorageSharedKeyCredential | undefined;
      if (!sharedCred) throw new Error('Missing StorageSharedKeyCredential');

      const sas = generateBlobSASQueryParameters(
        {
          containerName: container,
          blobName,
          permissions: BlobSASPermissions.parse('r'),
          startsOn,
          expiresOn,
          protocol: SASProtocol.Https,
        },
        sharedCred
      ).toString();

      const sasUrl = `${blobClient.url}?${sas}`;

      const cacheHeaders = {
        ...cors,
        'Cache-Control': 'public, max-age=3600',
      };

      if (wantsJson) {
        return {
          status: 200,
          jsonBody: { url: sasUrl },
          headers: cacheHeaders,
        };
      }

      const response = {
        status: 302,
        headers: {
          ...cacheHeaders,
          Location: sasUrl,
        },
      };
      return response;
    } catch (err: any) {
      ctx.error?.('[imagesGet] error', err?.message || err);
      return { status: 500, jsonBody: { error: 'Failed to resolve image', detail: String(err?.message || err) }, headers: cors };
    }
  },
});
