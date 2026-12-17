import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { BlobSASPermissions, SASProtocol, StorageSharedKeyCredential, generateBlobSASQueryParameters } from '@azure/storage-blob';
import { getJobForAccounts } from './db/jobs';
import { AccountResolutionError, requireAccountIds } from './util/headers';

function storageCreds() {
  const account = process.env.STORAGE_ACCOUNT;
  const key = process.env.STORAGE_KEY;
  if (account && key) return { account, key };
  const conn = process.env.STORAGE_CONN || process.env.AzureWebJobsStorage || '';
  const parts = Object.fromEntries(conn.split(';').filter(Boolean).map(kv => {
    const [k, ...r] = kv.split('='); return [k, r.join('=')];
  })) as any;
  if (parts.AccountName && parts.AccountKey) return { account: String(parts.AccountName), key: String(parts.AccountKey) };
  throw new Error('No storage credentials');
}

app.http('jobs-get', {
  route: 'jobs/{id}',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const id = (req.params as any)['id'];
      if (!id) return { status: 400, jsonBody: { error: 'id required' } };
      const accountIds = await requireAccountIds(req);

      const job = await getJobForAccounts(id, accountIds);
      if (!job) return { status: 404, jsonBody: { error: 'not_found' } };

      // Attach a short-lived SAS to the output when done
      let assetUrl: string | undefined;
      if (job.status === 'done' && job.resultBlobName) {
        const { account, key } = storageCreds();
        const cred = new StorageSharedKeyCredential(account, key);
        const expiresOn = new Date(Date.now() + 10 * 60 * 1000);
        const sas = generateBlobSASQueryParameters({
          containerName: process.env.ASSETS_CONTAINER || 'pet-assets',
          blobName: job.resultBlobName,
          permissions: BlobSASPermissions.parse('r'),
          protocol: SASProtocol.Https,
          startsOn: new Date(),
          expiresOn,
        }, cred).toString();
        assetUrl = `https://${account}.blob.core.windows.net/${process.env.ASSETS_CONTAINER || 'pet-assets'}/${encodeURIComponent(job.resultBlobName)}?${sas}`;
      }

      return { headers: { 'cache-control': 'no-store' }, jsonBody: { ...job, assetUrl } };
    } catch (err: any) {
      if (err instanceof AccountResolutionError) {
        return { status: 401, jsonBody: { error: 'unauthorized' } };
      }
      throw err;
    }
  }
});
