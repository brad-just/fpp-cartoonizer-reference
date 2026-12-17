import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { listMockupBatchesForAsset } from '@petapp/common';
import { toMockupBatchView } from './mockupsShared';
import { requireAccountId, AccountResolutionError } from './util/headers';

function coalesceTimestamp(doc: { updatedAt?: string; completedAt?: string; createdAt?: string }): number {
  if (doc.updatedAt) {
    const t = Date.parse(doc.updatedAt);
    if (!Number.isNaN(t)) return t;
  }
  if (doc.completedAt) {
    const t = Date.parse(doc.completedAt);
    if (!Number.isNaN(t)) return t;
  }
  if (doc.createdAt) {
    const t = Date.parse(doc.createdAt);
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

export async function getMockupsForAsset(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const assetId = ((req.params as any)?.assetId || '').trim();
    if (!assetId) {
      return { status: 400, jsonBody: { error: 'cartoonAssetId required' } };
    }

    const batches = await listMockupBatchesForAsset(accountId, assetId);
    if (!batches.length) {
      return { status: 404, jsonBody: { error: 'not_found' } };
    }

    const latest = batches.reduce((best, current) =>
      coalesceTimestamp(current) > coalesceTimestamp(best) ? current : best
    );

    const view = await toMockupBatchView(latest);
    return {
      status: 200,
      jsonBody: {
        batch: view,
        pollAfterSeconds: Number(process.env.MOCKUP_POLL_AFTER_SECONDS || 10),
      },
      headers: { 'cache-control': 'no-store' },
    };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    console.error('[mockupsAssetGet] error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error', message: err?.message || 'Unhandled error' } };
  }
}

app.http('mockups-asset-get', {
  route: 'mockups/assets/{assetId}',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: getMockupsForAsset,
});
