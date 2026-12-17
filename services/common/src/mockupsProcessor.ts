import { QueueClient } from '@azure/storage-queue';
import { blobService } from './util/storage';
import { updateVariant, upsertMockupBatch } from './db/mockupBatches';
import type { MockupBatchDoc } from './types';

const MOCKUP_CONTAINER = process.env.MOCKUP_CONTAINER || process.env.MOCKUP_ASSETS_CONTAINER || 'mockups';
const NOTIFY_QUEUE = process.env.MOCKUP_NOTIFY_QUEUE || 'mockup-ready-notifications';

const nowIso = () => new Date().toISOString();

async function enqueueNotification(batch: MockupBatchDoc) {
  const conn = process.env.STORAGE_CONN;
  if (!conn) throw new Error('STORAGE_CONN not configured');
  const client = new QueueClient(conn, NOTIFY_QUEUE);
  await client.createIfNotExists();
  await client.sendMessage(JSON.stringify({ batchId: batch.id, accountId: batch.accountId }));
}

async function uploadMockup(url: string, accountId: string, batchId: string, variantKey: string, index: number) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download failed (${response.status})`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const contentType = response.headers.get('content-type') || 'image/png';

  const safeKey = variantKey.replace(/[^a-zA-Z0-9\-]/g, '-');
  const ext = contentType.includes('png') ? 'png' : contentType.includes('jpeg') ? 'jpg' : 'png';
  const blobName = `${accountId}/${batchId}/${safeKey}-${index}.${ext}`;

  const container = blobService.getContainerClient(MOCKUP_CONTAINER);
  await container.createIfNotExists();
  const blob = container.getBlockBlobClient(blobName);
  await blob.uploadData(buffer, {
    blobHTTPHeaders: {
      blobContentType: contentType,
      blobCacheControl: 'public, max-age=31536000',
    },
  });

  return { blobName, blobUrl: blob.url };
}

export async function completeVariantWithUploads(params: {
  batch: MockupBatchDoc;
  variantKey: string;
  uploads: Array<{ blobName: string; blobUrl: string }>;
  disableNotification?: boolean;
}) {
  const { batch, variantKey, uploads, disableNotification } = params;
  if (!uploads.length) return batch;

  const variant = batch.products.find((p) => p.key === variantKey);
  if (!variant) {
    // Variant not found - this can happen if the batch was replaced by a newer request
    // with different products. Log at warn level and return null to indicate no update.
    const existingKeys = batch.products.map((p) => p.key);
    console.warn('[mockupsProcessor] variant not found in batch (batch may have been replaced)', {
      batchId: batch.id,
      accountId: batch.accountId,
      variantKey,
      existingVariantKeys: existingKeys,
      productCount: batch.products.length,
    });
    return null;
  }
  if (variant.status === 'complete' && (variant.imageBlobNames?.length || variant.imageUrls?.length)) {
    return batch;
  }

  const existingBlobNames = Array.isArray(variant.imageBlobNames) ? variant.imageBlobNames : [];
  const existingUrls = Array.isArray(variant.imageUrls) ? variant.imageUrls : [];
  const mergedNames = Array.from(new Set([...existingBlobNames, ...uploads.map((u) => u.blobName)]));
  const mergedUrls = Array.from(new Set([...existingUrls, ...uploads.map((u) => u.blobUrl)]));

  const updated = await updateVariant(batch, variantKey, {
    status: 'complete',
    imageBlobNames: mergedNames,
    imageUrls: mergedUrls,
    completedAt: nowIso(),
    errorCode: undefined,
    errorMessage: undefined,
    failureCount: 0,
  });

  // updateVariant returns null if the variant was not found (batch replaced)
  if (!updated) {
    return null;
  }

  if (!disableNotification && updated.status === 'complete') {
    const history = Array.isArray(updated.notificationHistory) ? [...updated.notificationHistory] : [];
    const alreadyNotified = history.some((entry) => entry.channel === 'push');
    if (!alreadyNotified && updated.pushToken) {
      await enqueueNotification(updated);
      history.push({ channel: 'push', at: nowIso() });
      return upsertMockupBatch({ ...updated, notificationHistory: history });
    }
  }

  return updated;
}

export async function completeVariantFromUrls(params: {
  batch: MockupBatchDoc;
  variantKey: string;
  urls: string[];
  disableNotification?: boolean;
}) {
  const { batch, variantKey, urls, disableNotification } = params;
  if (!urls.length) return batch;

  const uploaded: Array<{ blobName: string; blobUrl: string }> = [];
  for (let i = 0; i < urls.length; i += 1) {
    const url = urls[i];
    try {
      const result = await uploadMockup(url, batch.accountId, batch.id, variantKey, i);
      uploaded.push(result);
    } catch (err: any) {
      console.error('[mockupsProcessor] upload failed', err?.message || err);
    }
  }

  if (!uploaded.length) return batch;
  return completeVariantWithUploads({ batch, variantKey, uploads: uploaded, disableNotification });
}
