import { createHash } from 'crypto';
import sharp from 'sharp';
import { blobService, makeReadUrl, extractBlobNameFromUrl } from '@petapp/common';

type EnsureOptions = {
  sourceUrl: string;
  sourceBlobName?: string | null;
  targetWidth: number;
  targetHeight: number;
  tolerance?: number;
  container?: string;
  sasMinutes?: number;
};

type EnsureResult = {
  url: string;
  blobName?: string;
};

type PlacementDimensions = {
  width: number;
  height: number;
};

const DEFAULT_TOLERANCE = 0.02; // 2%
const DEFAULT_CONTAINER = process.env.ASSETS_CONTAINER || 'pet-assets';
const DEFAULT_SAS_MINUTES = Number(process.env.PRINT_ASSET_SAS_MINUTES || 5 * 24 * 60); // align with order SAS default (5 days)

export async function ensureDesignAspect(options: EnsureOptions): Promise<EnsureResult> {
  const { sourceUrl, targetWidth, targetHeight } = options;
  if (!sourceUrl) throw new Error('sourceUrl_required');
  if (!targetWidth || !targetHeight) {
    return { url: sourceUrl, blobName: options.sourceBlobName ?? undefined };
  }

  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE;
  const container = options.container || DEFAULT_CONTAINER;
  const sasMinutes = options.sasMinutes ?? DEFAULT_SAS_MINUTES;

  // Try to derive an identifier from the blob name or URL for hashing
  const baseIdentifier = options.sourceBlobName || extractBlobNameSafely(sourceUrl) || sourceUrl;
  const ratioKey = `${Math.round(targetWidth)}x${Math.round(targetHeight)}`;
  const hash = createHash('sha1').update(`${baseIdentifier}|${ratioKey}`).digest('hex');
  const blobName = `design-derived/${hash}_${ratioKey}.png`;

  const containerClient = blobService.getContainerClient(container);
  const blobClient = containerClient.getBlockBlobClient(blobName);

  if (await blobClient.exists()) {
    return { url: await makeReadUrl(container, blobName, sasMinutes), blobName };
  }

  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`design_fetch_failed:${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());

  const image = sharp(buffer);
  const metadata = await image.metadata();
  const srcWidth = metadata.width ?? 0;
  const srcHeight = metadata.height ?? 0;
  if (!srcWidth || !srcHeight) {
    throw new Error('design_metadata_unavailable');
  }

  const srcRatio = srcWidth / srcHeight;
  const targetRatio = targetWidth / targetHeight;
  const diff = Math.abs(srcRatio - targetRatio) / targetRatio;

  if (diff <= tolerance) {
    return { url: sourceUrl, blobName: options.sourceBlobName ?? undefined };
  }

  const resized = await image
    .resize(Math.round(targetWidth), Math.round(targetHeight), {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  try {
    await blobClient.uploadData(resized, {
      blobHTTPHeaders: { blobContentType: 'image/png' },
    });
  } catch (err: any) {
    const code = err?.details?.errorCode || err?.statusCode;
    if (!(code === 'BlobAlreadyExists' || code === 409)) {
      throw err;
    }
  }

  return { url: await makeReadUrl(container, blobName, sasMinutes), blobName };
}

function extractBlobNameSafely(url: string): string | undefined {
  try {
    return extractBlobNameFromUrl(url);
  } catch {
    return undefined;
  }
}

export function extractPlacementDimensions(position: any): PlacementDimensions | null {
  if (!position || typeof position !== 'object') return null;
  const width = toPositiveNumber(position.width) ?? toPositiveNumber(position.area_width);
  const height = toPositiveNumber(position.height) ?? toPositiveNumber(position.area_height);
  if (!width || !height) return null;
  return { width, height };
}

function toPositiveNumber(value: any): number | null {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}
