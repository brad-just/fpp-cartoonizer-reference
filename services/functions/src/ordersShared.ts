import { blobService, makeReadUrl } from '@petapp/common';
import { accountCanAccessBlob } from './util/blobAccess';
import { ensureDesignAspect, extractPlacementDimensions } from './util/designAssets';
import { getMockupBatch } from '@petapp/common';
import type { MockupBatchDoc, MockupVariantDoc } from '@petapp/common';
import type { OrderLineItem } from './db/orders';
import type { CartItem } from './db/carts';
import type { PrintfulOrderItem, PrintfulRecipient } from './vendors/printful';

export const DEFAULT_SAS_MINUTES = 5 * 24 * 60; // 5 days

export type ShippingInput = {
  name: string;
  address1: string;
  address2?: string;
  city: string;
  stateCode?: string;
  countryCode: string;
  zip: string;
  phone?: string;
  email?: string;
  saved?: boolean;
};

export function toCents(amount: number | null | undefined): number {
  if (amount === null || amount === undefined) return 0;
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function ensureAssetUrl(url?: string | null): string {
  if (!url || !url.trim()) throw new Error('missing_asset_url');
  return url;
}

export function buildPrintfulRecipient(shipping: ShippingInput): PrintfulRecipient {
  return {
    name: shipping.name?.trim() || 'Customer',
    address1: shipping.address1,
    address2: shipping.address2,
    city: shipping.city,
    state_code: shipping.stateCode,
    country_code: shipping.countryCode,
    zip: shipping.zip,
    phone: shipping.phone,
    email: shipping.email,
  };
}

export type FileConfig = {
  type?: string;
  placement?: string;
  orientation?: string;
  useCartAsset?: boolean;
  url?: string;
  filename?: string;
  position?: {
    area_width?: number;
    area_height?: number;
    width?: number;
    height?: number;
    top?: number;
    left?: number;
  };
};

export type OptionConfig = { id: string; value: string | number | boolean };

function normalizeOrientation(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return normalized || undefined;
}

function extractOrientation(meta: any): string | undefined {
  const direct =
    normalizeOrientation(meta?.orientation) ??
    normalizeOrientation(meta?.preferredOrientation) ??
    normalizeOrientation(meta?.printSide) ??
    normalizeOrientation(meta?.print_side);

  if (direct) return direct;

  const option = (meta?.options || []).find(
    (opt: OptionConfig) =>
      typeof opt?.id === 'string' &&
      ['print_side', 'print_placement', 'placement_side'].includes(opt.id) &&
      typeof opt.value === 'string'
  );

  return option ? normalizeOrientation(option.value) : undefined;
}

/** Reads the container and blob from a URL that points at our storage; null for any other URL. */
export function parseStorageUrl(rawUrl: string): { container: string; blobName: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`invalid_asset_url:${rawUrl}`);
  }

  if (parsed.pathname.startsWith('/api/images')) {
    const blobName = parsed.searchParams.get('blob');
    if (!blobName) {
      throw new Error(`missing_blob_param:${rawUrl}`);
    }
    const container =
      parsed.searchParams.get('container') ||
      parsed.searchParams.get('c') ||
      process.env.ASSETS_CONTAINER ||
      process.env.BLOB_CONTAINER ||
      'pet-assets';
    return { container, blobName };
  }

  // Local storage emulators put the account name in the path, so match on the endpoint too.
  const endpoint = blobService?.url ? new URL(blobService.url) : null;
  const basePath = endpoint ? endpoint.pathname.replace(/\/+$/, '') : '';
  const isOwnEndpoint = !!endpoint && parsed.origin === endpoint.origin && parsed.pathname.startsWith(`${basePath}/`);
  if (!isOwnEndpoint && !parsed.hostname.toLowerCase().endsWith('.blob.core.windows.net')) {
    return null;
  }

  const path = isOwnEndpoint ? parsed.pathname.slice(basePath.length) : parsed.pathname;
  const pathParts = path.replace(/^\/+/, '').split('/');
  const container = pathParts.shift();
  const blobName = pathParts.join('/');

  if (!container || !blobName) {
    throw new Error(`invalid_blob_path:${rawUrl}`);
  }

  return { container, blobName };
}

export async function resolveAssetUrl(rawUrl: string | null | undefined): Promise<string> {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error('missing_asset_url');
  }

  const ref = parseStorageUrl(rawUrl);
  return ref ? makeReadUrl(ref.container, ref.blobName, DEFAULT_SAS_MINUTES) : rawUrl;
}

/**
 * Cart values come from the caller. Before we sign or fetch one, it must name a
 * file in our storage that this account can access.
 */
async function assertOwnDesignSource(accountIds: string[], source: { url?: string | null; blobName?: string | null }) {
  const allowed = async (blobName: string, container?: string) =>
    (await Promise.all(accountIds.map((id) => accountCanAccessBlob(id, blobName, container)))).some(Boolean);
  if (source.blobName && !(await allowed(source.blobName))) {
    throw new Error('asset_not_allowed');
  }
  if (source.url) {
    const ref = parseStorageUrl(source.url);
    if (!ref) throw new Error('asset_not_allowed');
    // Blob URLs arrive percent-encoded; /api/images parameters are already decoded.
    if (!(await allowed(decodeURIComponent(ref.blobName), ref.container))) {
      throw new Error('asset_not_allowed');
    }
  }
}

function normalizeStoredFiles(files?: MockupVariantDoc['printfulFiles']): FileConfig[] | undefined {
  if (!Array.isArray(files) || !files.length) return undefined;
  const normalized: FileConfig[] = [];
  for (const file of files) {
    if (!file) continue;
    normalized.push({
      type: typeof file.type === 'string' ? file.type : undefined,
      placement: typeof file.placement === 'string' ? file.placement : undefined,
      orientation: typeof file.orientation === 'string' ? file.orientation : undefined,
      useCartAsset: file.useCartAsset === undefined ? true : Boolean(file.useCartAsset),
      url: typeof file.url === 'string' ? file.url : undefined,
      filename: typeof file.filename === 'string' ? file.filename : undefined,
      position: file.position,
    });
  }
  return normalized.length ? normalized : undefined;
}

function normalizeStoredOptions(options?: MockupVariantDoc['printfulOptions']): OptionConfig[] | undefined {
  if (!Array.isArray(options) || !options.length) return undefined;
  const normalized: OptionConfig[] = [];
  for (const option of options) {
    if (!option || typeof option.id !== 'string') continue;
    normalized.push({ id: option.id, value: option.value });
  }
  return normalized.length ? normalized : undefined;
}

async function mintDesignAssetUrl(blobName?: string | null, fallbackUrl?: string | null): Promise<string> {
  if (blobName) {
    try {
      return await makeReadUrl(process.env.ASSETS_CONTAINER || 'pet-assets', blobName, DEFAULT_SAS_MINUTES);
    } catch (err) {
      if (!fallbackUrl) throw err;
      return resolveAssetUrl(fallbackUrl);
    }
  }
  if (fallbackUrl) {
    return resolveAssetUrl(fallbackUrl);
  }
  throw new Error('missing_asset_url');
}

function selectFilesForOrientation(files: FileConfig[], requestedOrientation?: string): { files: FileConfig[]; orientation?: string } {
  if (!files?.length) {
    return { files };
  }

  const normalizedRequest = normalizeOrientation(requestedOrientation);
  const orientedFiles = files.filter((file) => normalizeOrientation(file.orientation));

  if (!orientedFiles.length) {
    return { files, orientation: normalizedRequest };
  }

  const neutralFiles = files.filter((file) => !normalizeOrientation(file.orientation));
  let selected = orientedFiles;
  let resolved = normalizedRequest;

  if (normalizedRequest === 'both') {
    selected = orientedFiles;
    resolved = 'both';
  } else if (normalizedRequest) {
    const matches = orientedFiles.filter((file) => normalizeOrientation(file.orientation) === normalizedRequest);
    if (matches.length) {
      selected = matches;
      resolved = normalizedRequest;
    } else {
      const fallback =
        orientedFiles.find((file) => normalizeOrientation(file.orientation) === 'left') ?? orientedFiles[0];
      selected = fallback ? [fallback] : orientedFiles;
      resolved = normalizeOrientation(selected[0]?.orientation) ?? normalizedRequest;
    }
  } else {
    const fallback =
      orientedFiles.find((file) => normalizeOrientation(file.orientation) === 'left') ?? orientedFiles[0];
    selected = fallback ? [fallback] : orientedFiles;
    resolved = normalizeOrientation(selected[0]?.orientation) ?? 'left';
  }

  const combined = [...selected];
  for (const file of neutralFiles) {
    combined.push(file);
  }

  return { files: combined, orientation: resolved };
}

export async function buildPrintfulItems(
  accountId: string,
  cartItems: OrderLineItem[],
  // Every account the caller holds; the gallery offers designs from all of them.
  ownerIds: string[] = [],
): Promise<PrintfulOrderItem[]> {
  const owners = Array.from(new Set([accountId, ...ownerIds]));
  const items: PrintfulOrderItem[] = [];
  const batchCache = new Map<string, MockupBatchDoc | null>();
  const variantCache = new Map<string, MockupVariantDoc | null>();

  for (const item of cartItems) {
    const cartMeta = (item.metadata ?? {}) as Record<string, any>;
    const meta = (cartMeta.printful ?? {}) as Record<string, any>;

    const mockupBatchId: string | undefined = cartMeta.mockupBatchId ?? meta.mockupBatchId;
    const mockupVariantKey: string | undefined = cartMeta.mockupVariantKey ?? meta.mockupVariantKey;

    let batchDoc: MockupBatchDoc | null = null;
    let variantDoc: MockupVariantDoc | null = null;

    if (mockupBatchId && mockupVariantKey) {
      const cacheKey = `${mockupBatchId}:${mockupVariantKey}`;
      variantDoc = variantCache.get(cacheKey) ?? null;
      batchDoc = batchCache.get(mockupBatchId) ?? null;

      if (variantDoc === null && !variantCache.has(cacheKey)) {
        if (!batchCache.has(mockupBatchId)) {
          try {
            batchCache.set(mockupBatchId, await getMockupBatch(mockupBatchId, accountId));
          } catch {
            batchCache.set(mockupBatchId, null);
          }
        }
        batchDoc = batchCache.get(mockupBatchId) ?? null;
        variantDoc = batchDoc?.products?.find((variant) => variant.key === mockupVariantKey) ?? null;
        variantCache.set(cacheKey, variantDoc ?? null);
      }
    }

    const explicitSourceUrl = (cartMeta.sourceAssetUrl as string | undefined) ?? (meta.sourceAssetUrl as string | undefined);
    const explicitBlobName = (cartMeta.sourceAssetBlobName as string | undefined) ?? (meta.sourceAssetBlobName as string | undefined);

    const variantSourceUrl = variantDoc?.sourceAssetUrl ?? batchDoc?.cartoonAssetUrl;
    const variantBlobName = batchDoc?.cartoonAssetBlobName ?? undefined;

    const designBlobName = explicitBlobName ?? variantBlobName;
    const designUrlCandidate = explicitSourceUrl ?? variantSourceUrl ?? item.assetUrl;
    // Values from the server's own mockup batch are trusted; only the caller's are checked.
    await assertOwnDesignSource(owners, {
      url: explicitSourceUrl ?? (variantSourceUrl ? undefined : item.assetUrl),
      blobName: explicitBlobName,
    });
    const primaryAssetUrl = await mintDesignAssetUrl(designBlobName, designUrlCandidate);

    let filesConfig: FileConfig[] | undefined = Array.isArray(meta.files) && meta.files.length ? (meta.files as FileConfig[]) : undefined;
    if (!filesConfig && cartMeta.files?.length) {
      filesConfig = cartMeta.files as FileConfig[];
    }
    if (!filesConfig && variantDoc?.printfulFiles?.length) {
      filesConfig = normalizeStoredFiles(variantDoc.printfulFiles);
    }
    if (!filesConfig || !filesConfig.length) {
      filesConfig = [{ placement: 'default', useCartAsset: true }];
    }

    const storedOptions = normalizeStoredOptions(variantDoc?.printfulOptions) ?? [];
    const metaOptions = Array.isArray(meta.options) ? (meta.options as OptionConfig[]) : [];
    const baseOptions: OptionConfig[] = [...storedOptions];
    for (const option of metaOptions) {
      baseOptions.push({ id: option.id, value: option.value });
    }

    const orientationPreference = extractOrientation({ ...meta, options: baseOptions });
    const { files: effectiveFilesConfig, orientation: resolvedOrientation } = selectFilesForOrientation(filesConfig, orientationPreference);

    const derivedCache = new Map<string, { url: string; blobName?: string }>();

    const files = await Promise.all(
      effectiveFilesConfig.map(async (file) => {
        const shouldUseCartAsset = file.useCartAsset === undefined ? true : Boolean(file.useCartAsset);
        let url: string;
        if (shouldUseCartAsset) {
          url = primaryAssetUrl;
          const dims = extractPlacementDimensions(file.position);
          if (dims) {
            const cacheKey = `${dims.width}x${dims.height}`;
            let derived = derivedCache.get(cacheKey);
            if (!derived) {
              try {
                derived = await ensureDesignAspect({
                  sourceUrl: primaryAssetUrl,
                  sourceBlobName: designBlobName,
                  targetWidth: dims.width,
                  targetHeight: dims.height,
                });
                if (derived) {
                  derivedCache.set(cacheKey, derived);
                }
              } catch (err) {
                if ((process.env.NODE_ENV || '').toLowerCase() !== 'production') {
                  console.warn('[orders] aspect ensure failed', err);
                }
              }
            }
            if (derived?.url) {
              url = derived.url;
            }
          }
        } else if (file.url) {
          url = await resolveAssetUrl(ensureAssetUrl(file.url));
        } else {
          url = primaryAssetUrl;
        }
        return {
          type: file.type,
          placement: file.placement,
          url,
          filename: file.filename,
          position: file.position,
        };
      })
    );

    // `meta` is the catalog mapping the server stored; other cart metadata is the caller's.
    const variantId = meta.variantId;
    if (!variantId) {
      throw new Error(`missing_printful_variant:${item.productId}:${item.variant}`);
    }

    const options = (() => {
      const opts: OptionConfig[] = baseOptions.map((opt) => ({ id: opt.id, value: opt.value }));
      if (resolvedOrientation && resolvedOrientation !== 'both') {
        const idx = opts.findIndex((opt) => opt.id === 'print_side');
        if (idx >= 0) {
          opts[idx] = { ...opts[idx], value: resolvedOrientation };
        } else {
          opts.push({ id: 'print_side', value: resolvedOrientation });
        }
      }
      return opts;
    })();

    items.push({
      variant_id: variantId,
      quantity: item.qty,
      name: item.title,
      retail_price: (item.unitPrice / 100).toFixed(2),
      files,
      options,
      external_id: item.id,
    } satisfies PrintfulOrderItem);
  }

  return items;
}

function toStringArray(input: any): string[] | undefined {
  if (!input) return undefined;
  if (Array.isArray(input)) {
    const filtered = input
      .map((value) => (typeof value === 'string' ? value : undefined))
      .filter((value): value is string => !!value && !!value.trim());
    return filtered.length ? filtered : undefined;
  }
  if (typeof input === 'string' && input.trim()) {
    return [input.trim()];
  }
  return undefined;
}

export function cartItemsToOrderLineItems(cartItems: CartItem[]): OrderLineItem[] {
  return cartItems.map((item) => {
    const cartMeta = (item.metadata ?? {}) as Record<string, any>;
    const mockupImageBlobNames =
      toStringArray(cartMeta.mockupImageBlobNames) ||
      toStringArray(cartMeta.imageBlobNames);
    const mockupImageUrls =
      toStringArray(cartMeta.mockupImageUrls) ||
      toStringArray(cartMeta.imageUrls);
    const mockupPreviewUrl =
      typeof cartMeta.mockupPreviewUrl === 'string' ? cartMeta.mockupPreviewUrl : undefined;
    const mockupImageContainer =
      typeof cartMeta.mockupImageContainer === 'string'
        ? cartMeta.mockupImageContainer
        : typeof cartMeta.imageContainer === 'string'
        ? cartMeta.imageContainer
        : undefined;
    return {
      id: item.id,
      productId: item.productId,
      variant: item.variant,
      title: item.title,
      qty: Math.max(1, item.qty),
      unitPrice: Math.max(0, item.price),
      assetUrl: item.assetUrl,
      previewUrl: mockupPreviewUrl,
      imageBlobNames: mockupImageBlobNames,
      imageBlobName: mockupImageBlobNames?.[0],
      imageContainer: mockupImageContainer,
      imageUrls: mockupImageUrls,
      metadata: item.metadata,
    };
  });
}
