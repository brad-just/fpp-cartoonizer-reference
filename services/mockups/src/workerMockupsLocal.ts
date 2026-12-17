import { app, InvocationContext } from '@azure/functions';
import sharp, { OverlayOptions, ResizeOptions } from 'sharp';
import { blobService, getMockupBatch, updateVariant, MockupVariantDoc, LocalMockupRenderer, completeVariantWithUploads } from '@petapp/common';

const DEBUG_MOCKUPS = (process.env.DEBUG_MOCKUPS ?? '').toLowerCase() === 'true';

const LOCAL_MOCKUP_QUEUE = process.env.LOCAL_MOCKUP_QUEUE || 'local-mockups';

// Limit sharp's internal cache to reduce memory pressure
// Default is 50MB for memory and 10 files - reduce both
sharp.cache({ memory: 50, files: 5, items: 100 });
// Limit concurrent sharp operations - match queue batchSize
sharp.concurrency(4);

function getMemoryUsageMB(): { heapUsed: number; heapTotal: number; rss: number } {
  const mem = process.memoryUsage();
  return {
    heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
    heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
    rss: Math.round(mem.rss / 1024 / 1024),
  };
}

function clearSharpCache(): void {
  // Clear sharp's internal caches to free memory
  sharp.cache(false);
  sharp.cache({ memory: 50, files: 5, items: 100 });
}

// In-memory cache for mockup asset buffers (base images, masks, etc.)
// These are static files that don't change, so caching avoids repeated blob downloads
// and reduces memory churn from repeated allocations
type CachedAsset = {
  buffer: Buffer;
  lastAccessed: number;
  size: number;
};

const assetCache = new Map<string, CachedAsset>();
const ASSET_CACHE_MAX_SIZE_MB = 150; // Max total cache size in MB - tuned for B1 resources
const ASSET_CACHE_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes - longer cache for reused assets

function getAssetCacheSizeMB(): number {
  let total = 0;
  for (const entry of assetCache.values()) {
    total += entry.size;
  }
  return Math.round(total / 1024 / 1024);
}

function pruneAssetCache(): void {
  const now = Date.now();
  const maxBytes = ASSET_CACHE_MAX_SIZE_MB * 1024 * 1024;

  // First pass: remove expired entries
  for (const [key, entry] of assetCache.entries()) {
    if (now - entry.lastAccessed > ASSET_CACHE_MAX_AGE_MS) {
      assetCache.delete(key);
    }
  }

  // Second pass: if still over limit, remove oldest entries
  let totalSize = 0;
  for (const entry of assetCache.values()) {
    totalSize += entry.size;
  }

  if (totalSize > maxBytes) {
    const entries = Array.from(assetCache.entries()).sort(
      (a, b) => a[1].lastAccessed - b[1].lastAccessed
    );
    for (const [key, entry] of entries) {
      if (totalSize <= maxBytes) break;
      assetCache.delete(key);
      totalSize -= entry.size;
    }
  }
}

async function getCachedAsset(containerName: string, blobName: string): Promise<Buffer> {
  const cacheKey = `${containerName}/${blobName}`;
  const cached = assetCache.get(cacheKey);

  if (cached) {
    cached.lastAccessed = Date.now();
    return cached.buffer;
  }

  // Download and cache
  const container = blobService.getContainerClient(containerName);
  const blob = container.getBlobClient(blobName);
  try {
    const { readableStreamBody } = await blob.download();
    if (!readableStreamBody) throw new Error(`Blob ${blobName} has no content`);
    const buffer = await streamToBuffer(readableStreamBody);

    // Prune cache before adding new entry
    pruneAssetCache();

    assetCache.set(cacheKey, {
      buffer,
      lastAccessed: Date.now(),
      size: buffer.length,
    });

    return buffer;
  } catch (err: any) {
    throw new Error(`Failed to download blob ${containerName}/${blobName}: ${err?.message || err}`);
  }
}

const MOCKUP_ASSET_CONTAINER = process.env.LOCAL_MOCKUP_ASSET_CONTAINER || 'mockup-assets';
const MOCKUP_CONTAINER = process.env.MOCKUP_CONTAINER || process.env.MOCKUP_ASSETS_CONTAINER || 'mockups';

type LocalConfig = NonNullable<MockupVariantDoc['localConfig']>;

const SUPPORTED_RENDERERS: LocalMockupRenderer[] = ['tshirt-v1', 'framed-print-v1', 'sticker-v1'];

function isSupportedRenderer(value: unknown): value is LocalMockupRenderer {
  return typeof value === 'string' && SUPPORTED_RENDERERS.includes(value as LocalMockupRenderer);
}

type ModulateSettings = {
  brightness?: number;
  saturation?: number;
  hue?: number;
  lightness?: number;
};

type RendererAdjustments = {
  blur?: number;
  sharpenSigma?: number;
  modulate?: ModulateSettings;
};

type RendererPreset = {
  designFit: ResizeOptions['fit'];
  allowEnlargement: boolean;
  maskFeather: number;
  maskThreshold: number;
  designAdjustments?: RendererAdjustments;
  postAdjustments?: RendererAdjustments;
};

const RENDERER_PRESETS: Record<LocalMockupRenderer, RendererPreset> = {
  'tshirt-v1': {
    designFit: 'inside',
    allowEnlargement: false,
    maskFeather: 1.2,
    maskThreshold: 32,
    designAdjustments: {
      blur: 0.3,
      sharpenSigma: 0.3,
      modulate: { brightness: 0.99, saturation: 0.96 },
    },
    postAdjustments: {
      blur: 0.3,
      modulate: { brightness: 1.02, saturation: 0.99 },
    },
  },
  'framed-print-v1': {
    designFit: 'inside',
    allowEnlargement: true,
    maskFeather: 0,
    maskThreshold: 220,
  },
  'sticker-v1': {
    designFit: 'inside',
    allowEnlargement: false,
    maskFeather: 1.2,
    maskThreshold: 32,
    designAdjustments: {
      blur: 0.3,
      sharpenSigma: 0.3,
      modulate: { brightness: 0.99, saturation: 0.96 },
    },
    postAdjustments: {
      modulate: { brightness: 1.02, saturation: 0.99 },
    },
  },
};

function getRendererPreset(renderer: LocalMockupRenderer): RendererPreset {
  return RENDERER_PRESETS[renderer] ?? RENDERER_PRESETS['tshirt-v1'];
}

type SingleVariantMessage = {
  batchId: string;
  accountId: string;
  variantKey: string;
  productId: string;
  variantId: string;
  designUrl: string;
  designFilename?: string;
  renderer: 'local';
  localConfig: LocalConfig;
};

type BatchedVariantItem = {
  variantKey: string;
  productId: string;
  variantId: string;
  localConfig: LocalConfig;
  // When true, this variant shares a mockup with other variants of the same product
  sharedMockup?: boolean;
  // Lower number = higher priority (processed first). Default: 100.
  priority?: number;
};

type BatchedMessage = {
  batchId: string;
  accountId: string;
  designUrl: string;
  designFilename?: string;
  renderer: 'local-batch';
  variants: BatchedVariantItem[];
};

type QueueMessage = SingleVariantMessage | BatchedMessage;

function isSingleVariantMessage(value: any): value is SingleVariantMessage {
  return (
    value &&
    typeof value.batchId === 'string' &&
    typeof value.accountId === 'string' &&
    typeof value.variantKey === 'string' &&
    typeof value.productId === 'string' &&
    typeof value.variantId === 'string' &&
    typeof value.designUrl === 'string' &&
    value.renderer === 'local' &&
    value.localConfig &&
    typeof value.localConfig.renderer === 'string' &&
    isSupportedRenderer(value.localConfig.renderer) &&
    typeof value.localConfig.baseBlobName === 'string' &&
    typeof value.localConfig.maskBlobName === 'string'
  );
}

function isBatchedMessage(value: any): value is BatchedMessage {
  return (
    value &&
    typeof value.batchId === 'string' &&
    typeof value.accountId === 'string' &&
    typeof value.designUrl === 'string' &&
    value.renderer === 'local-batch' &&
    Array.isArray(value.variants) &&
    value.variants.length > 0 &&
    value.variants.every(
      (v: any) =>
        typeof v.variantKey === 'string' &&
        typeof v.productId === 'string' &&
        typeof v.variantId === 'string' &&
        v.localConfig &&
        typeof v.localConfig.renderer === 'string' &&
        isSupportedRenderer(v.localConfig.renderer) &&
        typeof v.localConfig.baseBlobName === 'string' &&
        typeof v.localConfig.maskBlobName === 'string'
    )
  );
}

function isQueueMessage(value: any): value is QueueMessage {
  return isSingleVariantMessage(value) || isBatchedMessage(value);
}

function parseMessage(entry: unknown): QueueMessage | null {
  if (!entry) return null;
  if (isQueueMessage(entry)) return entry;
  if (typeof entry === 'string') {
    try {
      const decoded = Buffer.from(entry, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded);
      if (isQueueMessage(parsed)) return parsed;
    } catch {
      try {
        const parsed = JSON.parse(entry);
        if (isQueueMessage(parsed)) return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}


async function uploadComposite(
  buffer: Buffer,
  contentType: string,
  accountId: string,
  batchId: string,
  variantKey: string
): Promise<{ blobName: string; blobUrl: string }> {
  const container = blobService.getContainerClient(MOCKUP_CONTAINER);
  await container.createIfNotExists();
  const safeKey = variantKey.replace(/[^a-zA-Z0-9\-]/g, '-');
  const blobName = `${accountId}/${batchId}/${safeKey}-local-${Date.now()}.jpg`;
  const blob = container.getBlockBlobClient(blobName);
  await blob.uploadData(buffer, {
    blobHTTPHeaders: {
      blobContentType: contentType,
      blobCacheControl: 'public, max-age=31536000',
    },
  });
  return { blobName, blobUrl: blob.url };
}

async function fetchDesign(url: string): Promise<Buffer> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  } catch (err: any) {
    throw new Error(`Failed to fetch design from ${url}: ${err?.message || err}`);
  }
}

async function addStickerOutline(
  alphaSourceBuffer: Buffer,
  designBuffer: Buffer,
  width: number,
  height: number,
  outlineSizePx?: number
): Promise<Buffer> {
  const minDimension = Math.min(width, height);
  const outlineSize =
    outlineSizePx ?? Math.max(1, Math.min(3, Math.round(minDimension * 0.004)));
  if (outlineSize <= 0) return designBuffer;

  const shapeAlphaThreshold = 96;

  const { data: designData, info: designInfo } = await sharp(alphaSourceBuffer)
    .ensureAlpha()
    .extractChannel('alpha')
    .threshold(shapeAlphaThreshold)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = designInfo.channels;
  const pixelCount = width * height;
  const baseAlpha = Buffer.alloc(pixelCount);
  for (let i = 0, p = 0; p < pixelCount; p += 1, i += channels) {
    const a = designData[i];
    baseAlpha[p] = a > 0 ? 255 : 0;
  }

  const outlineAlpha = Buffer.alloc(pixelCount);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    const yStart = Math.max(0, y - outlineSize);
    const yEnd = Math.min(height - 1, y + outlineSize);
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x;
      if (baseAlpha[idx] !== 0) continue;
      const xStart = Math.max(0, x - outlineSize);
      const xEnd = Math.min(width - 1, x + outlineSize);
      let hasNeighbor = false;
      for (let ny = yStart; ny <= yEnd && !hasNeighbor; ny += 1) {
        const neighborRow = ny * width;
        for (let nx = xStart; nx <= xEnd; nx += 1) {
          if (baseAlpha[neighborRow + nx] !== 0) {
            hasNeighbor = true;
            break;
          }
        }
      }
      if (hasNeighbor) {
        outlineAlpha[idx] = 255;
      }
    }
  }

  const expandedAlpha = Buffer.alloc(pixelCount);
  for (let p = 0; p < pixelCount; p += 1) {
    expandedAlpha[p] = baseAlpha[p] > 0 || outlineAlpha[p] > 0 ? 255 : 0;
  }

  const outerEdgeAlpha = Buffer.alloc(pixelCount);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    const yStart = Math.max(0, y - 1);
    const yEnd = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x;
      if (expandedAlpha[idx] === 0 || outlineAlpha[idx] === 0) continue;
      const xStart = Math.max(0, x - 1);
      const xEnd = Math.min(width - 1, x + 1);
      let touchesOutside = false;
      for (let ny = yStart; ny <= yEnd && !touchesOutside; ny += 1) {
        const neighborRow = ny * width;
        for (let nx = xStart; nx <= xEnd; nx += 1) {
          if (expandedAlpha[neighborRow + nx] === 0) {
            touchesOutside = true;
            break;
          }
        }
      }
      if (touchesOutside) {
        outerEdgeAlpha[idx] = 255;
      }
    }
  }

  const outlineRgba = Buffer.alloc(pixelCount * 4);
  const edgeGray = 210;
  for (let p = 0, i = 0; p < pixelCount; p += 1, i += 4) {
    if (outerEdgeAlpha[p] > 0) {
      outlineRgba[i] = edgeGray;
      outlineRgba[i + 1] = edgeGray;
      outlineRgba[i + 2] = edgeGray;
      outlineRgba[i + 3] = 255;
      continue;
    }
    const alpha = outlineAlpha[p];
    if (alpha > 0) {
      outlineRgba[i] = 255;
      outlineRgba[i + 1] = 255;
      outlineRgba[i + 2] = 255;
      outlineRgba[i + 3] = alpha;
    }
  }

  const outline = await sharp(outlineRgba, { raw: { width, height, channels: 4 } }).png().toBuffer();

  const maskedDesign = await sharp(designBuffer)
    .ensureAlpha()
    .composite([
      {
        input: baseAlpha,
        raw: {
          width,
          height,
          channels: 1,
        },
        blend: 'dest-in',
      },
    ])
    .png()
    .toBuffer();

  return sharp(outline)
    .composite([{ input: maskedDesign, blend: 'over' }])
    .png()
    .toBuffer();
}

function expandBinaryMask(
  maskData: Buffer,
  width: number,
  height: number,
  channels: number,
  radius: number
): Buffer {
  const pixelCount = width * height;
  const baseAlpha = Buffer.alloc(pixelCount);
  for (let i = 0, p = 0; p < pixelCount; p += 1, i += channels) {
    baseAlpha[p] = maskData[i] > 0 ? 255 : 0;
  }
  if (radius <= 0) return baseAlpha;

  const expanded = Buffer.alloc(pixelCount);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    const yStart = Math.max(0, y - radius);
    const yEnd = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x;
      if (baseAlpha[idx] !== 0) {
        expanded[idx] = 255;
        continue;
      }
      const xStart = Math.max(0, x - radius);
      const xEnd = Math.min(width - 1, x + radius);
      let hasNeighbor = false;
      for (let ny = yStart; ny <= yEnd && !hasNeighbor; ny += 1) {
        const neighborRow = ny * width;
        for (let nx = xStart; nx <= xEnd; nx += 1) {
          if (baseAlpha[neighborRow + nx] !== 0) {
            hasNeighbor = true;
            break;
          }
        }
      }
      if (hasNeighbor) {
        expanded[idx] = 255;
      }
    }
  }

  return expanded;
}

type RenderInput = {
  designUrl: string;
  localConfig: LocalConfig;
};

async function renderMockup(input: RenderInput): Promise<Buffer> {
  const config = input.localConfig;
  if (!isSupportedRenderer(config.renderer)) {
    throw new Error(`Unsupported local renderer: ${config.renderer}`);
  }

  // Use cached asset loading for static mockup templates (base, mask, shading, overlay)
  // These are reused across renders and caching avoids repeated blob downloads
  const [baseBuffer, maskBuffer, shadingBufferRaw, overlayBufferRaw, designBuffer] = await Promise.all([
    getCachedAsset(MOCKUP_ASSET_CONTAINER, config.baseBlobName),
    getCachedAsset(MOCKUP_ASSET_CONTAINER, config.maskBlobName),
    config.shadingBlobName ? getCachedAsset(MOCKUP_ASSET_CONTAINER, config.shadingBlobName) : Promise.resolve<Buffer | null>(null),
    config.overlayBlobName ? getCachedAsset(MOCKUP_ASSET_CONTAINER, config.overlayBlobName) : Promise.resolve<Buffer | null>(null),
    fetchDesign(input.designUrl),
  ]);

  const preset = getRendererPreset(config.renderer);
  const maskMetadata = await sharp(maskBuffer).metadata();
  if (config.maskType === 'alpha' && !maskMetadata.hasAlpha) {
    throw new Error('Mask configured for alpha channel but mask image has no alpha');
  }

  const baseMeta = await sharp(baseBuffer).metadata();
  const baseWidth = baseMeta.width ?? config.outputWidth ?? 1600;
  const baseHeight = baseMeta.height ?? config.outputHeight ?? 1600;

  const outputScale = Math.min(
    (config.outputWidth ?? baseWidth) / baseWidth,
    (config.outputHeight ?? baseHeight) / baseHeight
  );
  const desiredOutlinePx = 16;
  const stickerOutlineSize =
    config.renderer === 'sticker-v1'
      ? Math.max(2, Math.min(16, Math.round(desiredOutlinePx / Math.max(0.01, outputScale))))
      : 0;

  const maskResize = sharp(maskBuffer).resize(baseWidth, baseHeight, { fit: 'fill' });
  const useAlphaMask = config.maskType === 'alpha';
  const maskChannelBase = useAlphaMask
    ? maskResize.clone().ensureAlpha().extractChannel('alpha')
    : maskResize.clone().removeAlpha().toColourspace('b-w');

  const configuredMaskFeather =
    typeof config.maskFeather === 'number' && Number.isFinite(config.maskFeather)
      ? Math.max(0, config.maskFeather)
      : undefined;
  const maskFeather = useAlphaMask ? 0 : configuredMaskFeather ?? preset.maskFeather;

  const configuredMaskThreshold =
    typeof config.maskThreshold === 'number' && Number.isFinite(config.maskThreshold)
      ? Math.max(0, Math.min(255, Math.round(config.maskThreshold)))
      : undefined;
  const maskThreshold = configuredMaskThreshold ?? preset.maskThreshold;

  const maskAlphaSharp = maskChannelBase.clone();
  if (maskFeather > 0.001) {
    maskAlphaSharp.blur(maskFeather);
  }

  const maskBinarySharp = maskAlphaSharp.clone();
  if (maskThreshold >= 0) {
    maskBinarySharp.threshold(maskThreshold);
  }

  const { data: maskPixels, info: maskInfo } = await maskBinarySharp
    .raw()
    .toBuffer({ resolveWithObject: true });

  let minX = maskInfo.width;
  let minY = maskInfo.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < maskInfo.height; y += 1) {
    for (let x = 0; x < maskInfo.width; x += 1) {
      const idx = (y * maskInfo.width + x) * maskInfo.channels;
      const value = maskPixels[idx];
      if (value > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const rawMaskBounds = maxX >= minX && maxY >= minY
    ? {
        left: minX,
        top: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
      }
    : { left: 0, top: 0, width: baseWidth, height: baseHeight };

  const maxOutlineFromMask = Math.max(
    0,
    Math.floor(Math.min(rawMaskBounds.width, rawMaskBounds.height) / 2) - 1
  );
  const effectiveOutlineSize =
    config.renderer === 'sticker-v1' ? Math.min(stickerOutlineSize, maxOutlineFromMask) : 0;
  const outlineInset = Math.max(0, effectiveOutlineSize);
  const stickerBleed = config.renderer === 'sticker-v1' ? Math.max(4, effectiveOutlineSize * 2) : 0;
  const maskBounds = {
    left: Math.max(0, rawMaskBounds.left - stickerBleed),
    top: Math.max(0, rawMaskBounds.top - stickerBleed),
    width: Math.min(baseWidth, rawMaskBounds.left + rawMaskBounds.width + stickerBleed) - Math.max(0, rawMaskBounds.left - stickerBleed),
    height: Math.min(baseHeight, rawMaskBounds.top + rawMaskBounds.height + stickerBleed) - Math.max(0, rawMaskBounds.top - stickerBleed),
  };
  const placementBounds =
    outlineInset > 0 && maskBounds.width > outlineInset * 2 && maskBounds.height > outlineInset * 2
      ? {
          left: maskBounds.left + outlineInset,
          top: maskBounds.top + outlineInset,
          width: maskBounds.width - outlineInset * 2,
          height: maskBounds.height - outlineInset * 2,
        }
      : maskBounds;

  const desiredWidth =
    config.designArea?.width ?? config.outputWidth ?? Math.round(placementBounds.width);
  const desiredHeight =
    config.designArea?.height ?? config.outputHeight ?? Math.round(placementBounds.height);

  const resizeFit: ResizeOptions['fit'] = config.resizeFit ?? preset.designFit;
  const allowEnlargement = config.allowEnlargement ?? preset.allowEnlargement;

  const placementWidth = Math.max(1, Math.min(Math.round(desiredWidth), placementBounds.width));
  const placementHeight = Math.max(1, Math.min(Math.round(desiredHeight), placementBounds.height));

  const defaultLeft =
    placementBounds.left + Math.max(0, Math.floor((placementBounds.width - placementWidth) / 2));
  const defaultTop =
    placementBounds.top + Math.max(0, Math.floor((placementBounds.height - placementHeight) / 2));

  const requestedLeft = config.designArea?.left;
  const requestedTop = config.designArea?.top;

  const placementLeft = Math.max(
    placementBounds.left,
    Math.min(
      requestedLeft !== undefined ? Math.round(requestedLeft) : defaultLeft,
      placementBounds.left + placementBounds.width - placementWidth
    )
  );
  const placementTop = Math.max(
    placementBounds.top,
    Math.min(
      requestedTop !== undefined ? Math.round(requestedTop) : defaultTop,
      placementBounds.top + placementBounds.height - placementHeight
    )
  );

  const stickerBounds =
    config.renderer === 'sticker-v1'
      ? {
          left: placementLeft - effectiveOutlineSize,
          top: placementTop - effectiveOutlineSize,
          width: placementWidth + effectiveOutlineSize * 2,
          height: placementHeight + effectiveOutlineSize * 2,
        }
      : {
          left: placementLeft,
          top: placementTop,
          width: placementWidth,
          height: placementHeight,
        };

  const resizeOptions: ResizeOptions = {
    width: placementWidth,
    height: placementHeight,
    fit: resizeFit,
  };
  if (!allowEnlargement) {
    resizeOptions.withoutEnlargement = true;
  }

  const sourceDesignMeta = await sharp(designBuffer).metadata();
  const { data: designData, info: designInfo } = await sharp(designBuffer)
    .resize(resizeOptions)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const resizedActualWidth = designInfo.width;
  const resizedActualHeight = designInfo.height;

  const designCanvas = await sharp({
    create: {
      width: placementWidth,
      height: placementHeight,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      {
        input: designData,
        raw: {
          width: resizedActualWidth,
          height: resizedActualHeight,
          channels: 4,
        },
        left: Math.max(0, Math.floor((placementWidth - resizedActualWidth) / 2)),
        top: Math.max(0, Math.floor((placementHeight - resizedActualHeight) / 2)),
      },
    ])
    .png()
    .toBuffer();

  const designAdjustments = preset.designAdjustments;
  let preparedDesign = sharp(designCanvas).ensureAlpha();
  if (designAdjustments?.modulate) {
    preparedDesign = preparedDesign.modulate(designAdjustments.modulate);
  }
  if (typeof designAdjustments?.blur === 'number' && designAdjustments.blur > 0) {
    preparedDesign = preparedDesign.blur(designAdjustments.blur);
  }
  if (typeof designAdjustments?.sharpenSigma === 'number' && designAdjustments.sharpenSigma > 0) {
    preparedDesign = preparedDesign.sharpen(designAdjustments.sharpenSigma);
  }

  const designPreparedBuffer = await preparedDesign.png().toBuffer();

  const maskPatch = await maskAlphaSharp
    .clone()
    .extract({ left: placementLeft, top: placementTop, width: placementWidth, height: placementHeight })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const maskPatchBinary = await maskBinarySharp
    .clone()
    .extract({
      left: stickerBounds.left,
      top: stickerBounds.top,
      width: stickerBounds.width,
      height: stickerBounds.height,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const maskClip =
    config.renderer === 'sticker-v1' && stickerBleed > 0
      ? {
          data: expandBinaryMask(
            maskPatchBinary.data,
            maskPatchBinary.info.width,
            maskPatchBinary.info.height,
            maskPatchBinary.info.channels,
            stickerBleed
          ),
          channels: 1 as const,
        }
      : {
          data: maskPatchBinary.data,
          channels: maskPatchBinary.info.channels as 1,
        };

  const designMasked = config.renderer === 'sticker-v1'
    ? designPreparedBuffer
    : await sharp(designPreparedBuffer)
        .ensureAlpha()
        .composite([
          {
            input: maskPatch.data,
            raw: {
              width: maskPatch.info.width,
              height: maskPatch.info.height,
              channels: maskPatch.info.channels,
            },
            blend: 'dest-in',
          },
        ])
        .png()
        .toBuffer();

  const designFinalBuffer =
    config.renderer === 'sticker-v1'
      ? await (async () => {
          const expandedCanvas = await sharp({
            create: {
              width: stickerBounds.width,
              height: stickerBounds.height,
              channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: 0 },
            },
          })
            .composite([
              {
                input: designCanvas,
                left: effectiveOutlineSize,
                top: effectiveOutlineSize,
              },
            ])
            .png()
            .toBuffer();

          const expandedDesign = await sharp({
            create: {
              width: stickerBounds.width,
              height: stickerBounds.height,
              channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: 0 },
            },
          })
            .composite([
              {
                input: designMasked,
                left: effectiveOutlineSize,
                top: effectiveOutlineSize,
              },
            ])
            .png()
            .toBuffer();

          return addStickerOutline(
            expandedCanvas,
            expandedDesign,
            stickerBounds.width,
            stickerBounds.height,
            effectiveOutlineSize
          );
        })()
      : designMasked;

  const designFinalMaskedBuffer =
    config.renderer === 'sticker-v1'
      ? await sharp(designFinalBuffer)
          .ensureAlpha()
          .composite([
            {
              input: maskClip.data,
              raw: {
                width: maskPatchBinary.info.width,
                height: maskPatchBinary.info.height,
                channels: maskClip.channels,
              },
              blend: 'dest-in',
            },
          ])
          .png()
          .toBuffer()
      : designFinalBuffer;

  const composite: OverlayOptions[] = [
    {
      input: designFinalMaskedBuffer,
      top: stickerBounds.top,
      left: stickerBounds.left,
      blend: 'over',
    },
  ];

  const shadingOverlay = shadingBufferRaw
    ? await sharp(shadingBufferRaw)
        .ensureAlpha()
        .resize(baseWidth, baseHeight, { fit: 'cover' })
        .png()
        .toBuffer()
    : null;

  if (shadingOverlay) {
    composite.push({
      input: shadingOverlay,
      blend: 'multiply',
    });
  }

  if (overlayBufferRaw) {
    const overlay = await sharp(overlayBufferRaw)
      .ensureAlpha()
      .resize(baseWidth, baseHeight, { fit: 'fill' })
      .png()
      .toBuffer();
    composite.push({
      input: overlay,
      blend: 'over',
    });
  }

  let pipeline = sharp(baseBuffer)
    .flatten({ background: '#ffffff' })
    .ensureAlpha()
    .composite(composite);

  const postAdjustments = preset.postAdjustments;
  if (postAdjustments) {
    if (typeof postAdjustments.blur === 'number' && postAdjustments.blur > 0) {
      pipeline = pipeline.blur(postAdjustments.blur);
    }
    if (postAdjustments.modulate) {
      pipeline = pipeline.modulate(postAdjustments.modulate);
    }
  }

  if (config.outputWidth || config.outputHeight) {
    pipeline = pipeline.resize({
      width: config.outputWidth,
      height: config.outputHeight,
      fit: 'cover',
    });
  }

  return pipeline.jpeg({ quality: 90 }).toBuffer();
}

type VariantRenderJob = {
  variantKey: string;
  productId: string;
  variantId: string;
  localConfig: LocalConfig;
};

async function processVariant(
  job: VariantRenderJob,
  designUrl: string,
  batchId: string,
  accountId: string,
  batch: Awaited<ReturnType<typeof getMockupBatch>>,
  context: InvocationContext,
  debugLog: (...args: any[]) => void
): Promise<{ success: boolean; variantKey: string; batch?: Awaited<ReturnType<typeof getMockupBatch>> }> {
  if (!batch) {
    return { success: false, variantKey: job.variantKey };
  }

  const variant = batch.products.find((p) => p.key === job.variantKey);
  if (!variant) {
    context.log('[mockupsLocal] variant not found', job.variantKey);
    return { success: false, variantKey: job.variantKey };
  }

  if (variant.status === 'complete') {
    debugLog('[mockupsLocal] variant already complete', variant.key);
    return { success: true, variantKey: job.variantKey };
  }

  // Mark as rendering
  try {
    await updateVariant(batch, variant.key, {
      status: 'rendering',
      errorCode: undefined,
      errorMessage: undefined,
      updatedAt: new Date().toISOString(),
    });
    debugLog('[mockupsLocal] marked rendering', { batchId: batch.id, variantKey: variant.key });
  } catch (err: any) {
    context.error('[mockupsLocal] failed to set rendering status', err?.message || err);
  }

  const renderStartTime = Date.now();
  try {
    context.log('[mockupsLocal] starting render', {
      batchId,
      variantKey: job.variantKey,
      renderer: job.localConfig?.renderer,
    });
    const buffer = await renderMockup({ designUrl, localConfig: job.localConfig });
    const renderDurationMs = Date.now() - renderStartTime;
    debugLog('[mockupsLocal] render buffer created', { batchId, variantKey: job.variantKey, renderDurationMs, bufferSize: buffer.length });

    const upload = await uploadComposite(buffer, 'image/jpeg', accountId, batchId, job.variantKey);
    const totalDurationMs = Date.now() - renderStartTime;

    // Re-fetch batch to get latest state before completing
    const freshBatch = await getMockupBatch(batchId, accountId);
    if (!freshBatch) {
      context.error('[mockupsLocal] batch not found when completing variant', { batchId, accountId, variantKey: job.variantKey });
      return { success: false, variantKey: job.variantKey };
    }

    const completedBatch = await completeVariantWithUploads({
      batch: freshBatch,
      variantKey: job.variantKey,
      uploads: [upload],
    });

    if (!completedBatch) {
      context.error('[mockupsLocal] variant not found in batch when completing', { batchId, accountId, variantKey: job.variantKey });
      return { success: false, variantKey: job.variantKey };
    }

    context.log('[mockupsLocal] render complete', { batchId, variantKey: job.variantKey, totalDurationMs });
    return { success: true, variantKey: job.variantKey, batch: completedBatch };
  } catch (err: any) {
    const errorMessage = err?.message || 'Failed to render mockup';
    const durationMs = Date.now() - renderStartTime;
    context.error('[mockupsLocal] render failed', {
      errorMessage,
      stack: err?.stack,
      batchId,
      accountId,
      variantKey: job.variantKey,
      productId: job.productId,
      variantId: job.variantId,
      renderer: job.localConfig?.renderer,
      designUrl,
      baseBlobName: job.localConfig?.baseBlobName,
      maskBlobName: job.localConfig?.maskBlobName,
      shadingBlobName: job.localConfig?.shadingBlobName,
      overlayBlobName: job.localConfig?.overlayBlobName,
      durationMs,
    });

    // Mark failed
    const failureCount = (variant.failureCount ?? 0) + 1;
    try {
      const freshBatch = await getMockupBatch(batchId, accountId);
      if (freshBatch) {
        await updateVariant(freshBatch, variant.key, {
          status: 'failed',
          errorCode: 'local_render_error',
          errorMessage,
          failureCount,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (updateErr: any) {
      context.error('[mockupsLocal] failed to persist failure state', updateErr?.message || updateErr);
    }
    return { success: false, variantKey: job.variantKey };
  }
}

app.storageQueue('mockups-local-renderer', {
  queueName: LOCAL_MOCKUP_QUEUE,
  connection: 'AzureWebJobsStorage',
  handler: async (raw: unknown, context: InvocationContext) => {
    const debugLog = (...args: any[]) => {
      if (DEBUG_MOCKUPS) context.log(...args);
    };

    const message = parseMessage(raw);
    if (!message) {
      context.log('[mockupsLocal] invalid message payload', { raw });
      // Attempt to mark the variant failed so it can be retried with better data.
      try {
        const parsed = typeof raw === 'string' ? JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) : null;
        const batchId = (parsed as any)?.batchId;
        const accountId = (parsed as any)?.accountId;
        const variantKey = (parsed as any)?.variantKey;
        if (batchId && accountId && variantKey) {
          const batchDoc = await getMockupBatch(batchId, accountId);
          if (batchDoc) {
            await updateVariant(batchDoc, variantKey, {
              status: 'failed',
              errorCode: 'invalid_message',
              errorMessage: 'Local renderer payload invalid',
              updatedAt: new Date().toISOString(),
            });
          }
        }
      } catch {
        // ignore parsing failure
      }
      return;
    }

    const batchDoc = await getMockupBatch(message.batchId, message.accountId);
    if (!batchDoc) {
      context.log('[mockupsLocal] batch not found', message.batchId);
      return;
    }

    // Handle batched messages - process variants sequentially to avoid resource contention
    if (isBatchedMessage(message)) {
      const batchStartTime = Date.now();

      // Sort variants by priority before processing (lower number = higher priority)
      const DEFAULT_PRIORITY = 100;
      const sortedVariants = [...message.variants].sort(
        (a, b) => (a.priority ?? DEFAULT_PRIORITY) - (b.priority ?? DEFAULT_PRIORITY)
      );

      // Group variants by productId for shared mockup deduplication
      // Products with sharedMockup=true only need one render, result is copied to siblings
      const sharedGroups = new Map<string, BatchedVariantItem[]>();
      const independentVariants: BatchedVariantItem[] = [];

      for (const v of sortedVariants) {
        if (v.sharedMockup) {
          const group = sharedGroups.get(v.productId) || [];
          group.push(v);
          sharedGroups.set(v.productId, group);
        } else {
          independentVariants.push(v);
        }
      }

      // Sort each shared group internally by priority (first variant becomes primary)
      for (const group of sharedGroups.values()) {
        group.sort((a, b) => (a.priority ?? DEFAULT_PRIORITY) - (b.priority ?? DEFAULT_PRIORITY));
      }

      const sharedCount = Array.from(sharedGroups.values()).reduce((sum, g) => sum + g.length, 0);
      const renderCount = sharedGroups.size + independentVariants.length;

      context.log('[mockupsLocal] processing batched message', {
        batchId: message.batchId,
        variantCount: message.variants.length,
        sharedGroups: sharedGroups.size,
        sharedVariants: sharedCount,
        independentVariants: independentVariants.length,
        renderCount,
        variantKeys: message.variants.map((v) => v.variantKey),
        sharedGroupDetails: Array.from(sharedGroups.entries()).map(([productId, variants]) => ({
          productId,
          variantCount: variants.length,
          variantKeys: variants.map(v => v.variantKey),
          priorities: variants.map(v => v.priority ?? DEFAULT_PRIORITY),
        })),
        memory: getMemoryUsageMB(),
        assetCacheMB: getAssetCacheSizeMB(),
        assetCacheCount: assetCache.size,
      });

      const results: { success: boolean; variantKey: string }[] = [];

      // Track which shared groups we've already processed
      const processedSharedGroups = new Set<string>();

      // Process variants in priority order, handling shared groups when first encountered
      for (const v of sortedVariants) {
        if (v.sharedMockup) {
          // Check if we've already processed this shared group
          if (processedSharedGroups.has(v.productId)) {
            continue; // Already handled when we processed the primary
          }
          processedSharedGroups.add(v.productId);

          // Get the full group for this product (already sorted by priority)
          const group = sharedGroups.get(v.productId);
          if (!group || group.length === 0) continue;

          const primary = group[0];
          const siblings = group.slice(1);

          // Mark ALL siblings as 'rendering' immediately to prevent stale timeout retries
          // This is crucial because the sibling copy happens after primary completes,
          // and without this update, siblings would show as 'submitted' for 60+ seconds
          // which triggers a stale timeout retry
          if (siblings.length > 0) {
            try {
              const { saveAssetMockupVariants } = await import('@petapp/common');
              const now = new Date().toISOString();
              await saveAssetMockupVariants(message.accountId, batchDoc.cartoonAssetId, siblings.map(sibling => ({
                key: sibling.variantKey,
                productId: sibling.productId,
                variantId: sibling.variantId,
                status: 'rendering' as const,
                updatedAt: now,
              })));
              debugLog('[mockupsLocal] marked siblings as rendering', {
                primaryKey: primary.variantKey,
                siblingKeys: siblings.map(s => s.variantKey),
                productId: primary.productId,
              });
            } catch (err: any) {
              // Non-fatal: continue processing even if this update fails
              context.warn('[mockupsLocal] failed to mark siblings as rendering', {
                error: err?.message || err,
                primaryKey: primary.variantKey,
                siblingCount: siblings.length,
              });
            }
          }

          const job: VariantRenderJob = {
            variantKey: primary.variantKey,
            productId: primary.productId,
            variantId: primary.variantId,
            localConfig: primary.localConfig,
          };

          const result = await processVariant(job, message.designUrl, message.batchId, message.accountId, batchDoc, context, debugLog);
          results.push(result);

          context.log('[mockupsLocal] primary variant processed', {
            primaryKey: primary.variantKey,
            productId: primary.productId,
            success: result.success,
            siblingCount: siblings.length,
            siblingKeys: siblings.map(s => s.variantKey),
          });

          // If primary succeeded, copy result to sibling variants
          if (result.success && siblings.length > 0) {
            // Use the batch returned from processVariant to avoid stale data from re-fetching
            let currentBatch = result.batch;
            if (!currentBatch) {
              context.error('[mockupsLocal] batch not returned from processVariant', {
                batchId: message.batchId,
                accountId: message.accountId,
                primaryKey: primary.variantKey,
                siblingCount: siblings.length,
              });
              for (const sibling of siblings) {
                results.push({ success: false, variantKey: sibling.variantKey });
              }
              continue;
            }

            const primaryVariant = currentBatch.products.find((p) => p.key === primary.variantKey);
            if (!primaryVariant || primaryVariant.status !== 'complete') {
              context.error('[mockupsLocal] primary variant not complete when copying to siblings', {
                batchId: message.batchId,
                primaryKey: primary.variantKey,
                primaryStatus: primaryVariant?.status,
                primaryFound: !!primaryVariant,
                siblingCount: siblings.length,
              });
              for (const sibling of siblings) {
                results.push({ success: false, variantKey: sibling.variantKey });
              }
              continue;
            }

            // Build uploads array by pairing blob names with their URLs
            const blobNames = primaryVariant.imageBlobNames || [];
            const blobUrls = primaryVariant.imageUrls || [];
            const uploads = blobNames.map((blobName, i) => ({
              blobName,
              blobUrl: blobUrls[i] || '',
            }));

            context.log('[mockupsLocal] copying shared mockup to siblings', {
              primaryKey: primary.variantKey,
              siblingCount: siblings.length,
              siblingKeys: siblings.map(s => s.variantKey),
              uploadCount: uploads.length,
              blobNames,
              blobUrls,
              productId: primary.productId,
            });

            // Update all siblings in the batch document first (single DB write)
            for (const sibling of siblings) {
              const siblingVariant = currentBatch.products.find((p) => p.key === sibling.variantKey);
              if (siblingVariant) {
                siblingVariant.status = 'complete';
                siblingVariant.imageBlobNames = blobNames;
                siblingVariant.imageUrls = blobUrls;
                siblingVariant.completedAt = new Date().toISOString();
                siblingVariant.errorCode = undefined;
                siblingVariant.errorMessage = undefined;
                siblingVariant.failureCount = 0;
                siblingVariant.updatedAt = new Date().toISOString();
              }
            }

            // Save the batch once with all siblings updated
            try {
              const { upsertMockupBatch } = await import('@petapp/common');
              currentBatch = await upsertMockupBatch(currentBatch);

              // Now sync to asset document (single write with all siblings)
              const { saveAssetMockupVariants } = await import('@petapp/common');
              const assetUpdates = siblings.map(sibling => ({
                key: sibling.variantKey,
                productId: sibling.productId,
                variantId: sibling.variantId,
                status: 'complete' as const,
                imageUrls: blobUrls,
                imageBlobNames: blobNames,
                imageContainer: blobNames.length ? (process.env.MOCKUP_CONTAINER || 'mockups') : undefined,
                completedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                errorCode: undefined,
                errorMessage: undefined,
                failureCount: 0,
              }));

              await saveAssetMockupVariants(currentBatch.accountId, currentBatch.cartoonAssetId, assetUpdates);

              context.log('[mockupsLocal] successfully copied shared mockups to all siblings', {
                primaryKey: primary.variantKey,
                siblingCount: siblings.length,
                siblingKeys: siblings.map(s => s.variantKey),
                productId: primary.productId,
                assetId: currentBatch.cartoonAssetId,
              });

              for (const sibling of siblings) {
                results.push({ success: true, variantKey: sibling.variantKey });
                debugLog('[mockupsLocal] copied shared mockup to sibling', {
                  primaryKey: primary.variantKey,
                  siblingKey: sibling.variantKey,
                  productId: primary.productId,
                });
              }
            } catch (err: any) {
              context.error('[mockupsLocal] failed to copy shared mockups to siblings', {
                primaryKey: primary.variantKey,
                siblingCount: siblings.length,
                error: err?.message || err,
              });
              for (const sibling of siblings) {
                results.push({ success: false, variantKey: sibling.variantKey });
              }
            }
          } else if (!result.success && siblings.length > 0) {
            // Primary failed, mark siblings as failed too
            context.warn('[mockupsLocal] primary variant failed, marking siblings as failed', {
              primaryKey: primary.variantKey,
              productId: primary.productId,
              siblingCount: siblings.length,
              siblingKeys: siblings.map(s => s.variantKey),
            });
            for (const sibling of siblings) {
              results.push({ success: false, variantKey: sibling.variantKey });
            }
          }
        } else {
          // Process independent variant
          const job: VariantRenderJob = {
            variantKey: v.variantKey,
            productId: v.productId,
            variantId: v.variantId,
            localConfig: v.localConfig,
          };
          const result = await processVariant(job, message.designUrl, message.batchId, message.accountId, batchDoc, context, debugLog);
          results.push(result);
        }
      }

      const succeeded = results.filter((r) => r.success).length;
      const failed = results.filter((r) => !r.success).length;
      const batchDurationMs = Date.now() - batchStartTime;

      // Clear sharp cache after batch to free memory
      clearSharpCache();

      context.log('[mockupsLocal] batch complete', {
        batchId: message.batchId,
        succeeded,
        failed,
        variantCount: message.variants.length,
        renderCount,
        savedRenders: message.variants.length - renderCount,
        batchDurationMs,
        avgPerVariantMs: Math.round(batchDurationMs / message.variants.length),
        memory: getMemoryUsageMB(),
        assetCacheMB: getAssetCacheSizeMB(),
        assetCacheCount: assetCache.size,
      });
      return;
    }

    // Handle single variant messages (backwards compatible)
    const singleMessage = message as SingleVariantMessage;
    debugLog('[mockupsLocal] start', {
      batchId: singleMessage.batchId,
      variantKey: singleMessage.variantKey,
      productId: singleMessage.productId,
      variantId: singleMessage.variantId,
    });

    const job: VariantRenderJob = {
      variantKey: singleMessage.variantKey,
      productId: singleMessage.productId,
      variantId: singleMessage.variantId,
      localConfig: singleMessage.localConfig,
    };

    await processVariant(job, singleMessage.designUrl, singleMessage.batchId, singleMessage.accountId, batchDoc, context, debugLog);

    // Clear sharp cache after render to free memory
    clearSharpCache();
  },
});
