import type { Container, SqlQuerySpec } from '@azure/cosmos';
import { getContainers } from './client';
import { MockupBatchDoc, MockupVariantDoc, MockupVariantStatus } from '../types';
import { saveAssetMockupVariants } from './petAssets';

const CONTAINER_ID = process.env.COSMOS_MOCKUPS_CONTAINER || process.env.COSMOS_MOCKUPBATCH_CONTAINER || 'mockupBatches';
const MOCKUP_CONTAINER = process.env.MOCKUP_CONTAINER || process.env.MOCKUP_ASSETS_CONTAINER || 'mockups';

function nowIso() {
  return new Date().toISOString();
}

function ensureContainer(containers: Awaited<ReturnType<typeof getContainers>>): Container {
  const anyContainers = containers as any;
  if (anyContainers.mockupBatches) return anyContainers.mockupBatches;
  if (CONTAINER_ID && anyContainers[CONTAINER_ID]) return anyContainers[CONTAINER_ID];
  if (CONTAINER_ID && anyContainers[CONTAINER_ID.toLowerCase?.() || '']) return anyContainers[CONTAINER_ID.toLowerCase()];
  return containers.database.container(CONTAINER_ID);
}

async function getContainer(): Promise<Container> {
  const containers = await getContainers();
  return ensureContainer(containers);
}

export async function getMockupBatch(batchId: string, accountId: string): Promise<MockupBatchDoc | null> {
  const container = await getContainer();
  try {
    const { resource } = await container.item(batchId, accountId).read<MockupBatchDoc>();
    return resource ?? null;
  } catch (err: any) {
    if (err?.code === 404) return null;
    throw err;
  }
}

export async function upsertMockupBatch(doc: MockupBatchDoc): Promise<MockupBatchDoc> {
  const container = await getContainer();
  const payload = { ...doc, updatedAt: nowIso() };
  await container.items.upsert(payload as any, { disableAutomaticIdGeneration: true });
  return payload;
}

export async function listMockupBatchesForAsset(accountId: string, cartoonAssetId: string): Promise<MockupBatchDoc[]> {
  const container = await getContainer();
  const query: SqlQuerySpec = {
    query: 'SELECT * FROM c WHERE c.accountId = @accountId AND c.cartoonAssetId = @asset ORDER BY c.createdAt DESC',
    parameters: [
      { name: '@accountId', value: accountId },
      { name: '@asset', value: cartoonAssetId },
    ],
  };
  const iterator = container.items.query<MockupBatchDoc>(query, { partitionKey: accountId, maxItemCount: 20 });
  const { resources } = await iterator.fetchAll();
  return resources ?? [];
}

export async function findMockupVariantByTask(taskKey: string): Promise<{ batch: MockupBatchDoc; variant: MockupVariantDoc; index: number } | null> {
  if (!taskKey) return null;
  const container = await getContainer();
  const query: SqlQuerySpec = {
    query: 'SELECT c.id, c.accountId, c.cartoonAssetId, c.products, c.status, c.pushToken, c.placeholderUrl, c.requestedVariants, c.createdAt, c.updatedAt, c.completedAt, c.notificationHistory FROM c JOIN v IN c.products WHERE v.taskKey = @taskKey',
    parameters: [{ name: '@taskKey', value: taskKey }],
  };

  const iterator = container.items.query<MockupBatchDoc>(query, { maxItemCount: 1 });
  const { resources } = await iterator.fetchNext();
  if (!resources?.length) return null;

  const batch = resources[0];
  const index = batch.products.findIndex((p) => p.taskKey === taskKey);
  if (index < 0) return null;
  return { batch, variant: batch.products[index], index };
}

export async function updateVariant(
  batch: MockupBatchDoc,
  variantKey: string,
  update: Partial<MockupVariantDoc> & { status?: MockupVariantStatus }
): Promise<MockupBatchDoc | null> {
  const products = Array.isArray(batch.products) ? [...batch.products] : [];
  const idx = products.findIndex((p) => p.key === variantKey);
  if (idx < 0) {
    // Variant not found - this can happen if the batch was replaced by a newer request
    // with different products. Log at warn level and return null to indicate no update.
    const existingKeys = products.map((p) => p.key);
    console.warn('[mockupBatches] variant not found for update (batch may have been replaced)', {
      batchId: batch.id,
      accountId: batch.accountId,
      variantKey,
      existingVariantKeys: existingKeys,
      productCount: products.length,
      updateStatus: update.status,
    });
    return null;
  }

  const current = products[idx];
  const updated: MockupVariantDoc = {
    ...current,
    ...update,
    status: update.status ?? current.status,
    updatedAt: nowIso(),
  };
  products[idx] = updated;

  const nextStatus = deriveBatchStatus(products);

  const next: MockupBatchDoc = {
    ...batch,
    products,
    status: nextStatus,
    updatedAt: nowIso(),
    completedAt: nextStatus === 'complete' ? nowIso() : batch.completedAt,
  };
  const persisted = await upsertMockupBatch(next);

  try {
    await saveAssetMockupVariants(batch.accountId, batch.cartoonAssetId, [
      {
        key: updated.key,
        productId: updated.productId,
        variantId: updated.variantId,
        status: updated.status,
        placeholderUrl: updated.placeholderUrl,
        imageUrls: updated.imageUrls,
        imageBlobNames: updated.imageBlobNames,
        imageContainer: updated.imageBlobNames?.length ? MOCKUP_CONTAINER : undefined,
        sourceAssetUrl: updated.sourceAssetUrl,
        updatedAt: updated.updatedAt,
        completedAt: updated.completedAt,
        submittedAt: updated.submittedAt,
        errorCode: updated.errorCode,
        errorMessage: updated.errorMessage,
        failureCount: updated.failureCount,
      },
    ]);
  } catch (err) {
    console.warn('[mockupBatches] failed to sync asset mockup variant', err);
  }

  return persisted;
}

export function deriveBatchStatus(products: MockupVariantDoc[]): MockupBatchDoc['status'] {
  if (!products?.length) return 'pending';
  const statuses = new Set(products.map((p) => p.status));
  if (statuses.size === 1 && statuses.has('complete')) return 'complete';
  if (statuses.has('failed') && !statuses.has('rendering') && !statuses.has('submitted')) return 'failed';
  if (statuses.has('complete')) return 'partial';
  if (statuses.has('submitted')) return 'processing';
  return 'pending';
}

export function newVariantKey(productId: string, variantId: string) {
  return `${productId}:${variantId}`;
}

export async function listBatchesNeedingPoll(limit = 20): Promise<MockupBatchDoc[]> {
  const container = await getContainer();
  const query: SqlQuerySpec = {
    query: `
      SELECT TOP @limit *
      FROM c
      WHERE c.status IN ('pending', 'processing', 'partial')
         OR EXISTS (
            SELECT VALUE v FROM v IN c.products
            WHERE v.status IN ('rendering', 'submitted')
          )
      ORDER BY c.updatedAt DESC
    `,
    parameters: [{ name: '@limit', value: Math.max(1, Math.min(limit, 100)) }],
  };
  const iterator = container.items.query<MockupBatchDoc>(query, { maxItemCount: limit });
  const { resources } = await iterator.fetchAll();
  return resources ?? [];
}
