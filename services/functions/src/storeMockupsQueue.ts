import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { QueueClient } from '@azure/storage-queue';
import { AccountResolutionError, requireAccountId } from './util/headers';
import { getPetAsset } from '@petapp/common';

type QueueRequestBody = {
  assetIds?: string[];
};

type QueueResult = {
  assetId: string;
  enqueued: boolean;
  reason?: string;
};

const STORE_QUEUE = process.env.STORE_MOCKUP_INIT_QUEUE || 'store-mockup-init';
const STORAGE_CONN = process.env.STORAGE_CONN;

app.http('store-mockups-queue', {
  route: 'store/mockups/queue',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const accountId = await requireAccountId(req);
      let payload: QueueRequestBody = {};
      try {
        payload = (await req.json()) as QueueRequestBody;
      } catch {
        payload = {};
      }
      const rawIds = Array.isArray(payload.assetIds) ? payload.assetIds : [];
      const assetIds = Array.from(new Set(rawIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean)));
      if (!assetIds.length) {
        return { status: 400, jsonBody: { error: 'assetIds_required' } };
      }

      if (!STORAGE_CONN) {
        return { status: 500, jsonBody: { error: 'storage_not_configured' } };
      }

      const queueClient = new QueueClient(STORAGE_CONN, STORE_QUEUE);
      await queueClient.createIfNotExists();

      const results: QueueResult[] = [];

      for (const assetId of assetIds) {
        const asset = await getPetAsset(assetId, accountId);
        if (!asset || asset.deleted || (asset.type && asset.type !== 'cartoon')) {
          results.push({ assetId, enqueued: false, reason: 'asset_not_found' });
          continue;
        }

        await queueClient.sendMessage(JSON.stringify({ accountId, assetId: asset.id }));
        results.push({ assetId: asset.id, enqueued: true });
        console.log('[storeMockupsQueue] enqueued asset', { assetId: asset.id, accountId });
      }

      return {
        status: 200,
        jsonBody: { results },
      };
    } catch (err: any) {
      if (err instanceof AccountResolutionError) {
        return { status: 401, jsonBody: { error: 'unauthorized' } };
      }
      console.error('[storeMockupsQueue] error', err?.message || err);
      return { status: 500, jsonBody: { error: 'server_error' } };
    }
  },
});
