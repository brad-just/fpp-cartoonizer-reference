import { app, type InvocationContext } from '@azure/functions';
import { createMockupBatchForAccount } from './mockupsPost';
import { getCatalog } from '@petapp/common';
import { getPetAsset, saveAssetMockupVariants, type AssetMockupEntry } from '@petapp/common';
import { determineMissingVariants } from './store/mockupUtils';

const STORE_QUEUE = process.env.STORE_MOCKUP_INIT_QUEUE || 'store-mockup-init';

type QueueMessage = {
  accountId?: string;
  assetId?: string;
};

function normalizeMessage(raw: unknown): { accountId: string; assetId: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const accountId = typeof (raw as any).accountId === 'string' ? (raw as any).accountId.trim() : '';
  const assetId = typeof (raw as any).assetId === 'string' ? (raw as any).assetId.trim() : '';
  if (!accountId || !assetId) return null;
  return { accountId, assetId };
}

app.storageQueue('worker-store-mockups', {
  queueName: STORE_QUEUE,
  connection: 'AzureWebJobsStorage',
  handler: async (raw: unknown, context: InvocationContext) => {
    const message = normalizeMessage(raw);
    if (!message) {
      context.warn('[workerStoreMockups] invalid queue payload', raw);
      return;
    }

    try {
      let asset = await getPetAsset(message.assetId, message.accountId);
      if (!asset || asset.deleted) {
        context.log('[workerStoreMockups] asset missing or deleted', message);
        return;
      }
      if (asset.type && asset.type !== 'cartoon') {
        context.log('[workerStoreMockups] skipping non-cartoon asset', { assetId: asset.id, type: asset.type });
        return;
      }

      const catalog = await getCatalog();
      if (!catalog.length) {
        context.log('[workerStoreMockups] no catalog variants available');
        return;
      }

      // Mark stale pending variants as failed so we have error context and they can be retried.
      const STALE_MS = Math.max(60_000, Number(process.env.STORE_MOCKUP_RENDERING_STALE_MS || 60_000));
      const now = Date.now();
      const staleUpdates: AssetMockupEntry[] = [];
      if (asset.mockups) {
        for (const entry of Object.values(asset.mockups)) {
          if (!entry) continue;
          if (entry.status !== 'submitted' && entry.status !== 'rendering') continue;
          const baseline = entry.updatedAt || entry.submittedAt || asset.updatedAt;
          const ts = baseline ? Date.parse(baseline) : NaN;
          if (!Number.isNaN(ts) && now - ts < STALE_MS) continue;
          staleUpdates.push({
            ...entry,
            status: 'failed',
            errorCode: 'stale_timeout',
            errorMessage: 'Mockup stalled; resubmitting',
            failureCount: (entry.failureCount ?? 0) + 1,
            updatedAt: new Date().toISOString(),
          });
        }
      }
      if (staleUpdates.length) {
        await saveAssetMockupVariants(message.accountId, asset.id, staleUpdates);
        const merged: Record<string, AssetMockupEntry> = { ...(asset.mockups || {}) };
        for (const entry of staleUpdates) {
          const key = entry.key || `${entry.productId}:${entry.variantId}`;
          if (key) merged[key] = entry;
        }
        asset = { ...asset, mockups: merged };
        context.log('[workerStoreMockups] marked stale variants failed', {
          assetId: asset.id,
          count: staleUpdates.length,
        });
      }

      const needed = determineMissingVariants(asset, catalog);
      if (!needed.length) {
        context.log('[workerStoreMockups] all variants already generated', { assetId: asset.id });
        return;
      }

      // Re-read the asset to get the latest state before processing
      // This helps avoid race conditions where variants completed between determineMissingVariants and now
      const freshAsset = await getPetAsset(message.assetId, message.accountId);
      const freshMockups = freshAsset?.mockups ?? {};

      // Filter out any variants that are now complete (raced with another worker)
      const stillNeeded = needed.filter(({ productId, variantId }) => {
        const key = `${productId}:${variantId}`;
        const entry = freshMockups[key];
        if (!entry) return true;
        if (entry.status === 'complete') {
          const hasImages = (entry.imageUrls?.length ?? 0) > 0 || (entry.imageBlobNames?.length ?? 0) > 0;
          if (hasImages) {
            context.log('[workerStoreMockups] skipping already-complete variant', { key, assetId: asset.id });
            return false;
          }
        }
        return true;
      });

      if (!stillNeeded.length) {
        context.log('[workerStoreMockups] all variants now complete after re-check', { assetId: asset.id });
        return;
      }

      await createMockupBatchForAccount(
        message.accountId,
        {
          cartoonAssetId: asset.id,
          products: stillNeeded,
          reuseCompleted: true,
        },
        { skipActiveReuse: true }
      );

      const nowIso = new Date().toISOString();
      await saveAssetMockupVariants(
        message.accountId,
        asset.id,
        stillNeeded.map(({ productId, variantId }) => ({
          key: `${productId}:${variantId}`,
          productId,
          variantId,
          status: 'submitted',
          updatedAt: nowIso,
        }))
      );
      context.log('[workerStoreMockups] scheduled mockups', {
        assetId: asset.id,
        count: stillNeeded.length,
        originalNeeded: needed.length,
        skippedComplete: needed.length - stillNeeded.length,
      });
    } catch (err: any) {
      context.error('[workerStoreMockups] error', err?.message || err);
    }
  },
});
