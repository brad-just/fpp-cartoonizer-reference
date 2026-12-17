import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { QueueClient } from '@azure/storage-queue';
import { createHash } from 'crypto';
import { requireAccountId, AccountResolutionError } from './util/headers';
import { findProductVariant } from '@petapp/common';
import type { LocalMockupConfig, LocalMockupRenderer } from '@petapp/common';
import { getPetAsset } from '@petapp/common';
import { deriveBatchStatus, listMockupBatchesForAsset, newVariantKey, upsertMockupBatch } from '@petapp/common';
import { MockupBatchDoc, MockupVariantDoc } from '@petapp/common';
import { MockupPrintfulFile, MockupPrintfulOption } from './types';
import { toMockupBatchView } from './mockupsShared';
import { makeReadUrl } from '@petapp/common';
import { ensureDesignAspect, extractPlacementDimensions } from './util/designAssets';

const DEBUG_MOCKUPS = (process.env.DEBUG_MOCKUPS ?? '').toLowerCase() === 'true';
const debugLog = (...args: any[]) => {
  if (DEBUG_MOCKUPS) console.log(...args);
};

interface CreateMockupRequest {
  cartoonAssetId?: string;
  products?: Array<{
    productId?: string;
    variantId?: string;
    placeholderUrl?: string;
  }>;
  pushToken?: string | null;
  reuseCompleted?: boolean;
}

const MOCKUP_QUEUE = process.env.MOCKUP_QUEUE_NAME || process.env.PRINTFUL_MOCKUP_QUEUE || 'printful-mockups';
const LOCAL_MOCKUP_QUEUE = process.env.LOCAL_MOCKUP_QUEUE || 'local-mockups';
const ASSETS_CONTAINER = process.env.ASSETS_CONTAINER || 'pet-assets';
const MAX_MOCKUP_FAILURES = Math.max(1, Number(process.env.MOCKUP_MAX_FAILURES || 3));

function coerceTemplateId(value: unknown): number | undefined {
  const raw = typeof value === 'string' ? Number(value) : value;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

type MockupQueueMessage = {
  batchId: string;
  accountId: string;
  variantKey: string;
  productId: string;
  variantId: string;
  designUrl: string;
  designFilename?: string;
  renderer: 'printful' | 'local';
  printfulProductId?: number;
  printfulVariantId?: number;
  files?: Array<Record<string, unknown>>;
  options?: Array<Record<string, unknown>>;
  productTemplateId?: number;
  localConfig?: MockupVariantDoc['localConfig'];
  // When true, this variant shares a mockup with other variants of the same product
  sharedMockup?: boolean;
  // Lower number = higher priority (processed first). Default: 100.
  priority?: number;
};

type BatchedLocalVariant = {
  variantKey: string;
  productId: string;
  variantId: string;
  localConfig: NonNullable<MockupVariantDoc['localConfig']>;
  // When true, this variant shares a mockup with other variants of the same product
  sharedMockup?: boolean;
  // Lower number = higher priority (processed first). Default: 100.
  priority?: number;
};

type BatchedLocalMessage = {
  batchId: string;
  accountId: string;
  designUrl: string;
  designFilename?: string;
  renderer: 'local-batch';
  variants: BatchedLocalVariant[];
};

function describeConnection(conn: string | undefined) {
  if (!conn) return { account: 'unset', hash: 'unset' };
  const match = /AccountName=([^;]+)/i.exec(conn);
  const account = match?.[1] || 'unknown';
  // Avoid leaking secrets; just emit a short hash so we can correlate.
  const hash = createHash('sha1').update(conn).digest('hex').slice(0, 8);
  return { account, hash };
}

const LOCAL_RENDERERS: LocalMockupRenderer[] = ['tshirt-v1', 'framed-print-v1', 'sticker-v1'];
const LOCAL_MASK_TYPES = new Set<NonNullable<LocalMockupConfig['maskType']>>(['luma', 'alpha']);
const LOCAL_RESIZE_FITS = new Set<NonNullable<LocalMockupConfig['resizeFit']>>([
  'cover',
  'contain',
  'fill',
  'inside',
  'outside',
]);

class MockupRequestError extends Error {
  status: number;
  body: Record<string, any>;

  constructor(status: number, body: Record<string, any>) {
    super(body?.error || 'mockup_request_error');
    this.status = status;
    this.body = body;
  }
}

function isLocalRenderer(value: unknown): value is LocalMockupRenderer {
  return typeof value === 'string' && LOCAL_RENDERERS.includes(value as LocalMockupRenderer);
}

function normalizeLocalMockupConfig(
  config?: LocalMockupConfig | MockupVariantDoc['localConfig'] | null
): MockupVariantDoc['localConfig'] | undefined {
  if (!config) return undefined;

  const area = config.designArea;
  let normalizedArea:
    | { width: number; height: number; top: number; left: number }
    | undefined;

  if (area) {
    if (
      typeof area.width !== 'number' ||
      typeof area.height !== 'number' ||
      typeof area.top !== 'number' ||
      typeof area.left !== 'number'
    ) {
      throw new Error('local mockup configuration has invalid designArea values');
    }
    normalizedArea = {
      width: area.width,
      height: area.height,
      top: area.top,
      left: area.left,
    };
  }

  const rawRenderer = config.renderer ?? 'tshirt-v1';
  if (!isLocalRenderer(rawRenderer)) {
    throw new Error(`local mockup configuration has unsupported renderer: ${rawRenderer}`);
  }

  const renderer: LocalMockupRenderer = rawRenderer;
  return {
    renderer,
    baseBlobName: config.baseBlobName,
    maskBlobName: config.maskBlobName,
    shadingBlobName: config.shadingBlobName,
    overlayBlobName: config.overlayBlobName,
    maskType: config.maskType && LOCAL_MASK_TYPES.has(config.maskType) ? config.maskType : undefined,
    resizeFit: config.resizeFit && LOCAL_RESIZE_FITS.has(config.resizeFit) ? config.resizeFit : undefined,
    allowEnlargement: typeof config.allowEnlargement === 'boolean' ? config.allowEnlargement : undefined,
    maskFeather:
      typeof config.maskFeather === 'number' && Number.isFinite(config.maskFeather) ? config.maskFeather : undefined,
    maskThreshold:
      typeof config.maskThreshold === 'number' && Number.isFinite(config.maskThreshold) ? config.maskThreshold : undefined,
    outputWidth: config.outputWidth,
    outputHeight: config.outputHeight,
    designArea: normalizedArea,
  };
}

function sanitizeFilesForStorage(files: Array<Record<string, unknown>> | undefined): MockupPrintfulFile[] {
  if (!Array.isArray(files) || !files.length) return [];
  const sanitized: MockupPrintfulFile[] = [];
  for (const file of files) {
    if (!file || typeof file !== 'object') continue;
    const entry: MockupPrintfulFile = {};
    if (typeof file.key === 'string') entry.key = file.key;
    if (typeof file.type === 'string') entry.type = file.type;
    if (typeof file.placement === 'string') entry.placement = file.placement;
    if (typeof file.orientation === 'string') entry.orientation = file.orientation;
    if (typeof file.filename === 'string') entry.filename = file.filename;
    const templateId = coerceTemplateId(
      (file as any).productTemplateId ?? (file as any).product_template_id
    );
    if (templateId !== undefined) entry.productTemplateId = templateId;
    if (file.position && typeof file.position === 'object') entry.position = file.position as MockupPrintfulFile['position'];
    if (typeof file.url === 'string') entry.url = file.url;
    entry.useCartAsset = file.useCartAsset === undefined ? true : Boolean(file.useCartAsset);
    sanitized.push(entry);
  }
  return sanitized;
}

function sanitizeOptionsForStorage(options: Array<Record<string, unknown>> | undefined): MockupPrintfulOption[] | undefined {
  if (!Array.isArray(options) || !options.length) return undefined;
  const sanitized: MockupPrintfulOption[] = [];
  for (const option of options) {
    if (!option || typeof option !== 'object') continue;
    const id = typeof option.id === 'string' ? option.id : undefined;
    if (!id) continue;
    const value = (option as any).value;
    if (value === undefined) continue;
    sanitized.push({ id, value });
  }
  return sanitized.length ? sanitized : undefined;
}

function normalizeProducts(list: CreateMockupRequest['products']): Array<{ productId: string; variantId: string; placeholderUrl?: string }> {
  if (!Array.isArray(list)) return [];
  const normalized: Array<{ productId: string; variantId: string; placeholderUrl?: string }> = [];
  const seen = new Set<string>();
  for (const item of list) {
    const productId = (item?.productId ?? '').trim();
    const variantId = (item?.variantId ?? '').trim();
    if (!productId || !variantId) continue;
    const key = `${productId}:${variantId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({ productId, variantId, placeholderUrl: item?.placeholderUrl?.trim() || undefined });
  }
  return normalized;
}

function mergePrintfulFiles(designUrl: string, configFiles?: any[], variantFiles?: any[]): Array<Record<string, unknown>> {
  const result: Array<Record<string, unknown>> = [];
  const sources = (variantFiles?.length ? variantFiles : configFiles) ?? [];
  for (const file of sources) {
    if (!file) continue;
    const payload: Record<string, unknown> = {};
    if (file.type) payload.type = file.type;
    if (file.placement) payload.placement = file.placement;
    if (file.orientation) payload.orientation = file.orientation;
    if (file.position) payload.position = file.position;
    if (file.filename) payload.filename = file.filename;
    const templateId = coerceTemplateId(file.productTemplateId ?? file.product_template_id);
    if (templateId !== undefined) payload.productTemplateId = templateId;
    if (file.useCartAsset === false) payload.useCartAsset = false;
    const url = file.useCartAsset ? designUrl : file.url;
    if (url) {
      payload.url = url;
    } else if (!payload.type && !payload.placement) {
      // Skip files without destination metadata or URL
      continue;
    }
    result.push(payload);
  }

  if (!result.length) {
    result.push({ placement: 'default', url: designUrl });
  }
  return result;
}

function mergePrintfulOptions(configOptions?: any[], variantOptions?: any[]): Array<Record<string, unknown>> | undefined {
  const merged = [...(configOptions ?? []), ...(variantOptions ?? [])].filter(Boolean);
  return merged.length ? merged : undefined;
}

function templateIdFromFiles(files?: any[]): number | undefined {
  if (!Array.isArray(files)) return undefined;
  for (const file of files) {
    const candidate = coerceTemplateId(
      file?.productTemplateId ?? (file as any)?.product_template_id
    );
    if (candidate !== undefined) {
      return candidate;
    }
  }
  return undefined;
}

function nowIso() {
  return new Date().toISOString();
}

async function resolveDesignUrl(blobName: string | undefined, fallbackUrl: string | undefined) {
  if (blobName) {
    try {
      return await makeReadUrl(ASSETS_CONTAINER, blobName, 60);
    } catch (err) {
      console.warn('[mockupsPost] failed to create SAS url for', blobName, err);
    }
  }
  if (fallbackUrl) return fallbackUrl;
  throw new Error('Design asset URL unavailable');
}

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

function hydrateFromExisting(
  existing: MockupBatchDoc[],
  requested: Array<{ productId: string; variantId: string }>
): Map<string, MockupVariantDoc> {
  const map = new Map<string, MockupVariantDoc>();

  for (const batch of existing) {
    for (const variant of batch.products ?? []) {
      const prev = map.get(variant.key);
      if (!prev || coalesceTimestamp(variant) > coalesceTimestamp(prev)) {
        map.set(variant.key, variant);
      }
    }
  }

  // Ensure only requested variants remain
  const requestedKeys = new Set(requested.map((p) => newVariantKey(p.productId, p.variantId)));
  for (const key of Array.from(map.keys())) {
    if (!requestedKeys.has(key)) map.delete(key);
  }

  return map;
}

function pickBestBatch(existing: MockupBatchDoc[], keys: string[]): MockupBatchDoc | null {
  let best: MockupBatchDoc | null = null;
  for (const batch of existing) {
    const coversAll = keys.every((key) =>
      (batch.products ?? []).some((variant) => variant.key === key && variant.status !== 'failed')
    );
    if (!coversAll) continue;
    if (!best || coalesceTimestamp(batch) > coalesceTimestamp(best)) {
      best = batch;
    }
  }
  return best;
}

function hasPendingVariants(batch: MockupBatchDoc): boolean {
  return (batch.products ?? []).some((variant) => variant.status === 'rendering' || variant.status === 'submitted');
}

function findActiveBatch(existing: MockupBatchDoc[], keys: string[]): MockupBatchDoc | null {
  const candidates = existing.filter((batch) => hasPendingVariants(batch));
  if (!candidates.length) return null;
  return pickBestBatch(candidates, keys);
}

function variantHasAssets(variant: MockupVariantDoc | undefined): boolean {
  if (!variant) return false;
  if (variant.status !== 'complete') return false;
  const blobCount = Array.isArray(variant.imageBlobNames) ? variant.imageBlobNames.length : 0;
  const urlCount = Array.isArray(variant.imageUrls) ? variant.imageUrls.length : 0;
  return blobCount > 0 || urlCount > 0;
}

async function enqueueMessages(messages: MockupQueueMessage[]) {
  if (!messages.length) return;
  const conn =
    process.env.STORAGE_CONN ||
    process.env.AzureWebJobsStorage ||
    (process.env.AZUREWEBJOBSSTORAGE as string | undefined);
  if (!conn) throw new Error('STORAGE_CONN or AzureWebJobsStorage not configured');
  const connSource = process.env.STORAGE_CONN ? 'STORAGE_CONN' : process.env.AzureWebJobsStorage ? 'AzureWebJobsStorage' : 'AZUREWEBJOBSSTORAGE';
  const connInfo = describeConnection(conn);

  // Separate local and printful messages
  const localMessages = messages.filter((m) => m.renderer === 'local');
  const printfulMessages = messages.filter((m) => m.renderer === 'printful');

  // Batch local messages by batchId+accountId+designUrl+productId
  // This groups variants by product, allowing parallel processing across products
  // while still batching variants of the same product together for shared mockup optimization
  const localBatches = new Map<string, BatchedLocalMessage>();
  for (const msg of localMessages) {
    if (!msg.localConfig) continue;
    const key = `${msg.batchId}:${msg.accountId}:${msg.designUrl}:${msg.productId}`;
    let batch = localBatches.get(key);
    if (!batch) {
      batch = {
        batchId: msg.batchId,
        accountId: msg.accountId,
        designUrl: msg.designUrl,
        designFilename: msg.designFilename,
        renderer: 'local-batch',
        variants: [],
      };
      localBatches.set(key, batch);
    }
    batch.variants.push({
      variantKey: msg.variantKey,
      productId: msg.productId,
      variantId: msg.variantId,
      localConfig: msg.localConfig,
      sharedMockup: msg.sharedMockup,
      priority: msg.priority,
    });
  }

  debugLog('[mockupsPost] enqueue plan', {
    connSource,
    connAccount: connInfo.account,
    connHash: connInfo.hash,
    localQueue: LOCAL_MOCKUP_QUEUE,
    printfulQueue: MOCKUP_QUEUE,
    localBatchCount: localBatches.size,
    localVariantCount: localMessages.length,
    printfulCount: printfulMessages.length,
  });

  const enqueuePromises: Promise<void>[] = [];

  // Enqueue batched local messages
  if (localBatches.size > 0) {
    enqueuePromises.push(
      (async () => {
        const client = new QueueClient(conn, LOCAL_MOCKUP_QUEUE);
        await client.createIfNotExists();
        for (const batch of localBatches.values()) {
          try {
            const res = await client.sendMessage(JSON.stringify(batch));
            debugLog('[mockupsPost] enqueued batched local message', {
              queue: LOCAL_MOCKUP_QUEUE,
              variantCount: batch.variants.length,
              variantKeys: batch.variants.map((v) => v.variantKey),
              account: connInfo.account,
              connHash: connInfo.hash,
              messageId: (res as any)?.messageId,
            });
          } catch (err: any) {
            console.error('[mockupsPost] failed to enqueue batched local message', {
              queue: LOCAL_MOCKUP_QUEUE,
              variantKeys: batch.variants.map((v) => v.variantKey),
              error: err?.message || err,
              account: connInfo.account,
              connHash: connInfo.hash,
            });
            throw err;
          }
        }
      })()
    );
  }

  // Enqueue printful messages individually (they go to external API)
  if (printfulMessages.length > 0) {
    enqueuePromises.push(
      (async () => {
        const client = new QueueClient(conn, MOCKUP_QUEUE);
        await client.createIfNotExists();
        for (const message of printfulMessages) {
          try {
            const res = await client.sendMessage(JSON.stringify(message));
            debugLog('[mockupsPost] enqueued printful message', {
              queue: MOCKUP_QUEUE,
              variantKey: message.variantKey,
              renderer: message.renderer,
              account: connInfo.account,
              connHash: connInfo.hash,
              messageId: (res as any)?.messageId,
            });
          } catch (err: any) {
            console.error('[mockupsPost] failed to enqueue printful message', {
              queue: MOCKUP_QUEUE,
              variantKey: message.variantKey,
              renderer: message.renderer,
              error: err?.message || err,
              account: connInfo.account,
              connHash: connInfo.hash,
            });
            throw err;
          }
        }
      })()
    );
  }

  await Promise.all(enqueuePromises);
}

export async function createMockupBatch(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const payload = (await req.json()) as CreateMockupRequest;
    const result = await processMockupBatchRequest(accountId, payload);
    return {
      status: 200,
      jsonBody: result,
      headers: { 'cache-control': 'no-store' },
    };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    if (err instanceof MockupRequestError) {
      return {
        status: err.status,
        jsonBody: err.body,
        headers: { 'cache-control': 'no-store' },
      };
    }
    console.error('[mockupsPost] error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error', message: err?.message || 'Unhandled error' } };
  }
}

export async function createMockupBatchForAccount(
  accountId: string,
  payload: CreateMockupRequest,
  options?: ProcessOptions
) {
  return processMockupBatchRequest(accountId, payload, options);
}

type ProcessOptions = { skipActiveReuse?: boolean };

async function processMockupBatchRequest(
  accountId: string,
  payload: CreateMockupRequest,
  options?: ProcessOptions
) {
  const skipActiveReuse = options?.skipActiveReuse === true;
  const cartoonAssetId = (payload.cartoonAssetId ?? '').trim();
  if (!cartoonAssetId) {
    throw new MockupRequestError(400, { error: 'cartoonAssetId required' });
  }

  const requestedProducts = normalizeProducts(payload.products);
  if (!requestedProducts.length) {
    throw new MockupRequestError(400, { error: 'products required' });
  }
  const requestedKeys = requestedProducts.map((entry) => newVariantKey(entry.productId, entry.variantId));
  debugLog('[mockupsPost] process request', {
    accountId,
    cartoonAssetId,
    requestedCount: requestedProducts.length,
    requestedKeys,
    skipActiveReuse,
  });

  const asset = await getPetAsset(cartoonAssetId, accountId);
  if (!asset) {
    throw new MockupRequestError(404, { error: 'asset_not_found' });
  }

  const designBlobName = asset.blobName ?? asset.resultBlobName ?? undefined;
  const designUrl = await resolveDesignUrl(designBlobName, asset.assetUrl);

  const existingBatches = await listMockupBatchesForAsset(accountId, cartoonAssetId);

  // Group requested products by productId for per-product batch handling
  const requestedByProduct = new Map<string, typeof requestedProducts>();
  for (const entry of requestedProducts) {
    const group = requestedByProduct.get(entry.productId) || [];
    group.push(entry);
    requestedByProduct.set(entry.productId, group);
  }

  if (!skipActiveReuse) {
    // Check if ALL requested products have complete batches with assets
    // Build a map of productId -> best existing batch for that product
    const batchByProduct = new Map<string, MockupBatchDoc>();
    for (const batch of existingBatches) {
      // Determine which product this batch belongs to (from cacheKey or products)
      const productIds = new Set((batch.products ?? []).map(v => v.productId));
      for (const productId of productIds) {
        const existing = batchByProduct.get(productId);
        if (!existing || coalesceTimestamp(batch) > coalesceTimestamp(existing)) {
          batchByProduct.set(productId, batch);
        }
      }
    }

    // Check if all requested variants are satisfied by existing batches
    let allSatisfied = true;
    const satisfiedBatches: MockupBatchDoc[] = [];
    for (const [productId, entries] of requestedByProduct.entries()) {
      const batch = batchByProduct.get(productId);
      if (!batch) {
        allSatisfied = false;
        break;
      }
      const productKeys = entries.map(e => newVariantKey(e.productId, e.variantId));
      const batchHasAll = productKeys.every(key =>
        variantHasAssets((batch.products ?? []).find(v => v.key === key))
      );
      if (!batchHasAll) {
        allSatisfied = false;
        break;
      }
      satisfiedBatches.push(batch);
    }

    if (allSatisfied && satisfiedBatches.length > 0) {
      // All products have complete batches - return combined view
      const combinedProducts = satisfiedBatches.flatMap(b => b.products ?? []);
      const combinedBatch: MockupBatchDoc = {
        ...satisfiedBatches[0],
        products: combinedProducts,
        requestedVariants: requestedKeys,
        status: deriveBatchStatus(combinedProducts),
      };
      const view = await toMockupBatchView(combinedBatch);
      return {
        batch: view,
        pollAfterSeconds: Number(process.env.MOCKUP_POLL_AFTER_SECONDS || 10),
      };
    }

    // Check for active batches with pending variants (still processing)
    const pendingBatches = existingBatches.filter(b => hasPendingVariants(b));
    if (pendingBatches.length > 0) {
      // Check if the pending batches cover all requested keys
      const pendingVariants = new Set(pendingBatches.flatMap(b => (b.products ?? []).map(v => v.key)));
      const allPending = requestedKeys.every(key => pendingVariants.has(key));
      if (allPending) {
        // Return combined view of pending batches
        const combinedProducts = pendingBatches.flatMap(b => b.products ?? []);
        const combinedBatch: MockupBatchDoc = {
          ...pendingBatches[0],
          products: combinedProducts,
          requestedVariants: requestedKeys,
          status: deriveBatchStatus(combinedProducts),
        };
        const view = await toMockupBatchView(combinedBatch);
        return {
          batch: view,
          pollAfterSeconds: Number(process.env.MOCKUP_POLL_AFTER_SECONDS || 10),
        };
      }
    }
  }

  const cachedVariants = hydrateFromExisting(existingBatches, requestedProducts);

  const products: MockupVariantDoc[] = [];
  const messages: MockupQueueMessage[] = [];

  for (const entry of requestedProducts) {
    const { productId, variantId, placeholderUrl } = entry;
    const variantKey = newVariantKey(productId, variantId);
    const catalogMatch = await findProductVariant(productId, variantId);
    if (!catalogMatch) {
      throw new MockupRequestError(400, { error: 'invalid_variant', productId, variantId });
    }
    const { product, variant } = catalogMatch;
    const productLocalConfig = product.localMockup;
    const variantLocalConfig = variant.localMockup;
    const provider = (variant.mockupProvider ?? product.mockupProvider) || undefined;
    const hasLocalConfig = !!variantLocalConfig || !!productLocalConfig;
    const useLocal = provider === 'local' || (provider === undefined && hasLocalConfig);
    const localConfig = useLocal ? (variantLocalConfig || productLocalConfig) : undefined;

    if (useLocal && !localConfig) {
      throw new MockupRequestError(400, { error: 'variant_missing_local_config', productId, variantId });
    }
    if (!useLocal && (!product.printfulProductId || !variant.printful?.variantId)) {
      throw new MockupRequestError(400, { error: 'variant_missing_printful_mapping', productId, variantId });
    }

    const cached = cachedVariants.get(variantKey);
    const canReuse =
      !skipActiveReuse &&
      !!cached &&
      cached.status === 'complete' &&
      ((cached.imageBlobNames?.length ?? 0) > 0 || (cached.imageUrls?.length ?? 0) > 0);

    if (canReuse) {
      products.push({
        ...cached,
        placeholderUrl: placeholderUrl ?? cached.placeholderUrl ?? undefined,
        updatedAt: nowIso(),
      });
      continue;
    }

    let derivedDesignUrl = designUrl;
    let derivedFilename = asset.blobName ?? asset.resultBlobName;
    let filesArray: Array<Record<string, unknown>> = [];
    let options: Array<Record<string, unknown>> | undefined;
    let storedFiles: MockupPrintfulFile[] = cached?.printfulFiles ?? [];
    let storedOptions: MockupPrintfulOption[] | undefined = cached?.printfulOptions;
    let productTemplateId: number | undefined = cached?.productTemplateId;

    if (!useLocal) {
      let files = mergePrintfulFiles(designUrl, product.defaultFiles, variant.printful?.files);
      const derivedCache = new Map<string, { url: string; blobName?: string }>();
      files = await Promise.all(
        files.map(async (file) => {
          if (!file) return file;
          const useCartAsset = (file as any).useCartAsset !== false && (file as any).url === designUrl;
          if (!useCartAsset) return file;
          const dims = extractPlacementDimensions((file as any).position);
          if (!dims) return file;
          const cacheKey = `${dims.width}x${dims.height}`;
          let derived = derivedCache.get(cacheKey);
          if (!derived) {
            try {
              derived = await ensureDesignAspect({
                sourceUrl: designUrl,
                sourceBlobName: designBlobName,
                targetWidth: dims.width,
                targetHeight: dims.height,
              });
              if (derived) {
                derivedCache.set(cacheKey, derived);
              }
            } catch (err) {
              console.warn('[mockupsPost] ensureDesignAspect failed', err);
            }
          }
          if (derived?.url) {
            return { ...file, url: derived.url, useCartAsset: false };
          }
          return file;
        })
      );
      const derivedPrimary = derivedCache.size ? Array.from(derivedCache.values())[0] : undefined;
      derivedDesignUrl = derivedPrimary?.url ?? designUrl;
      derivedFilename = derivedPrimary?.blobName ?? asset.blobName ?? asset.resultBlobName;

      filesArray = files as Array<Record<string, unknown>>;
      options = mergePrintfulOptions(undefined, variant.printful?.options);
      storedFiles = sanitizeFilesForStorage(filesArray);
      storedOptions = sanitizeOptionsForStorage(options);
      productTemplateId =
        coerceTemplateId(variant.printful?.productTemplateId) ??
        templateIdFromFiles(variant.printful?.files) ??
        templateIdFromFiles(product.defaultFiles) ??
        templateIdFromFiles(storedFiles);
    }

      const baseDoc: Partial<MockupVariantDoc> = cached
        ? {
            imageBlobNames: cached.imageBlobNames,
            imageUrls: cached.imageUrls,
            attempts: cached.attempts,
            printfulFiles: cached.printfulFiles,
            printfulOptions: cached.printfulOptions,
            sourceAssetUrl: cached.sourceAssetUrl,
            failureCount: cached.failureCount ?? 0,
            productTemplateId: cached.productTemplateId,
            generator: cached.generator,
            localConfig: normalizeLocalMockupConfig(cached.localConfig),
          }
        : {};

      const failureCount = skipActiveReuse ? 0 : Math.min(MAX_MOCKUP_FAILURES, baseDoc.failureCount ?? 0);
      const hasReachedFailureLimit = failureCount >= MAX_MOCKUP_FAILURES;
      const generator: 'printful' | 'local' = useLocal ? 'local' : 'printful';

      const normalizedLocalConfig =
        generator === 'local'
          ? normalizeLocalMockupConfig(localConfig ?? baseDoc.localConfig)
          : baseDoc.localConfig;

      const doc: MockupVariantDoc = {
        ...baseDoc,
        key: variantKey,
        productId,
        variantId,
        generator,
        printfulProductId: useLocal ? undefined : product.printfulProductId,
        printfulVariantId: useLocal ? undefined : variant.printful?.variantId,
        localConfig: normalizedLocalConfig,
        placeholderUrl: placeholderUrl ?? cached?.placeholderUrl ?? undefined,
        status: hasReachedFailureLimit ? 'failed' : 'rendering',
        taskKey: undefined,
        errorCode: undefined,
        errorMessage: undefined,
        submittedAt: undefined,
        completedAt: undefined,
        createdAt: cached?.createdAt ?? nowIso(),
        updatedAt: nowIso(),
        printfulFiles: storedFiles.length ? storedFiles : baseDoc.printfulFiles,
        printfulOptions: storedOptions ?? baseDoc.printfulOptions,
        sourceAssetUrl: derivedDesignUrl ?? baseDoc.sourceAssetUrl ?? designUrl,
        failureCount,
        productTemplateId: productTemplateId ?? baseDoc.productTemplateId,
      };

      doc.attempts = baseDoc.attempts ?? 0;

      if (hasReachedFailureLimit) {
        doc.errorCode = doc.errorCode ?? 'max_failures';
        doc.errorMessage = doc.errorMessage ?? `Mockup failed ${failureCount} times`;
      }

      products.push(doc);

      const stillPending =
        !skipActiveReuse &&
        cached &&
        (cached.status === 'rendering' || cached.status === 'submitted');

      // Force enqueue on skipActiveReuse to break out of stuck rendering/submitted variants.
      const shouldEnqueue = skipActiveReuse || (!stillPending && !hasReachedFailureLimit);

      if (shouldEnqueue && (!hasReachedFailureLimit || skipActiveReuse)) {
        if (generator === 'local') {
          if (!doc.localConfig) {
            throw new MockupRequestError(400, { error: 'variant_missing_local_config', productId, variantId });
          }
          messages.push({
            batchId: '',
            accountId,
            variantKey,
            productId,
            variantId,
            designUrl: derivedDesignUrl,
            designFilename: derivedFilename,
            renderer: 'local',
            localConfig: doc.localConfig,
            sharedMockup: product.sharedMockup,
            priority: variant.priority ?? product.priority,
          });
        } else {
          if (!product.printfulProductId || !variant.printful?.variantId) {
            throw new MockupRequestError(400, { error: 'variant_missing_printful_mapping', productId, variantId });
          }
        messages.push({
          batchId: '',
          accountId,
          variantKey,
          productId,
          variantId,
          designUrl: derivedDesignUrl,
          designFilename: derivedFilename,
          renderer: 'printful',
          printfulProductId: product.printfulProductId,
          printfulVariantId: variant.printful?.variantId,
          files: filesArray,
          options,
          productTemplateId: doc.productTemplateId,
        });
        }
    }
  }

  const now = nowIso();

  // Group products and messages by productId to create separate batch documents per product
  // This avoids concurrent updates to the same batch document from parallel workers
  const productGroups = new Map<string, { variants: MockupVariantDoc[]; messages: MockupQueueMessage[] }>();
  for (const product of products) {
    const group = productGroups.get(product.productId) || { variants: [], messages: [] };
    group.variants.push(product);
    productGroups.set(product.productId, group);
  }
  for (const msg of messages) {
    const group = productGroups.get(msg.productId);
    if (group) {
      group.messages.push(msg);
    }
  }

  debugLog('[mockupsPost] batch build', {
    products: products.length,
    messages: messages.length,
    productGroups: productGroups.size,
    skipActiveReuse,
    requested: requestedProducts.length,
  });

  // If no messages to enqueue, check for existing batches to reuse
  if (messages.length === 0) {
    debugLog('[mockupsPost] no messages to enqueue; checking reuse path', {
      requestedKeys,
    });
    const existing = pickBestBatch(existingBatches, products.map((p) => p.key));
    if (existing) {
      const mergedProducts = (existing.products ?? []).map((variant) => {
        const override = products.find((p) => p.key === variant.key);
        if (!override) return variant;
        return {
          ...variant,
          placeholderUrl: override.placeholderUrl ?? variant.placeholderUrl,
          updatedAt: nowIso(),
        };
      });
      const merged: MockupBatchDoc = {
        ...existing,
        products: mergedProducts,
        requestedVariants: products.map((p) => p.key),
        status: deriveBatchStatus(mergedProducts),
        updatedAt: now,
      };
      const refreshed = await upsertMockupBatch(merged);
      const view = await toMockupBatchView(refreshed);
      return {
        batch: view,
        pollAfterSeconds: Number(process.env.MOCKUP_POLL_AFTER_SECONDS || 10),
      };
    }
  }

  // Create separate batch documents for each product
  const savedBatches: MockupBatchDoc[] = [];
  const allMessagesToEnqueue: MockupQueueMessage[] = [];

  for (const [productId, group] of productGroups.entries()) {
    // Generate a unique batchId per product (includes productId in hash)
    const hash = createHash('sha1').update(`${accountId}:${cartoonAssetId}:${productId}`).digest('hex');
    const batchId = `mockup_${hash.slice(0, 40)}`;
    const batchStatus = deriveBatchStatus(group.variants);

    const batch: MockupBatchDoc = {
      id: batchId,
      accountId,
      cartoonAssetId,
      cartoonAssetBlobName: asset.blobName ?? asset.resultBlobName ?? undefined,
      cartoonAssetUrl: designUrl,
      pushToken: payload.pushToken || null,
      status: batchStatus,
      products: group.variants,
      requestedVariants: group.variants.map((p) => p.key),
      placeholderUrl: undefined,
      createdAt: now,
      updatedAt: now,
      completedAt: batchStatus === 'complete' ? now : undefined,
      cacheKey: `${accountId}:${cartoonAssetId}:${productId}`,
    };

    const saved = await upsertMockupBatch(batch);
    savedBatches.push(saved);

    // Assign batchId to messages for this product
    for (const msg of group.messages) {
      msg.batchId = saved.id;
      allMessagesToEnqueue.push(msg);
    }

    debugLog('[mockupsPost] created batch for product', {
      productId,
      batchId: saved.id,
      variantCount: group.variants.length,
      messageCount: group.messages.length,
    });
  }

  // Enqueue all messages
  await enqueueMessages(allMessagesToEnqueue.filter((m) => !!m));

  // Return a combined view - use the first batch as primary but include all variant info
  // The frontend polls the asset document directly anyway, so this is mainly for immediate response
  const primaryBatch = savedBatches[0];
  if (!primaryBatch) {
    throw new MockupRequestError(500, { error: 'no_batches_created' });
  }

  // Combine all products from all batches into a single view for the response
  const combinedProducts = savedBatches.flatMap((b) => b.products);
  const combinedBatch: MockupBatchDoc = {
    ...primaryBatch,
    products: combinedProducts,
    requestedVariants: combinedProducts.map((p) => p.key),
    status: deriveBatchStatus(combinedProducts),
  };

  const view = await toMockupBatchView(combinedBatch);
  return {
    batch: view,
    pollAfterSeconds: Number(process.env.MOCKUP_POLL_AFTER_SECONDS || 10),
  };
}

app.http('mockups-create', {
  route: 'mockups',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: createMockupBatch,
});
