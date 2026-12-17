import type { ProductDef, Variant, AssetMockupEntry, PetAsset } from '@petapp/common';

export type VariantRequest = {
  productId: string;
  variantId: string;
};

const STALE_SUBMITTED_MS = Math.max(60_000, Number(process.env.STORE_MOCKUP_PENDING_STALE_MS || 60_000));
const STALE_RENDERING_MS = Math.max(60_000, Number(process.env.STORE_MOCKUP_RENDERING_STALE_MS || 60_000));

function keyFor(productId: string, variantId: string) {
  return `${productId}:${variantId}`;
}

function isComplete(entry: AssetMockupEntry | undefined): boolean {
  if (!entry) return false;
  if (entry.status !== 'complete') return false;
  const hasImages = (entry.imageUrls?.length ?? 0) > 0 || (entry.imageBlobNames?.length ?? 0) > 0;
  return hasImages;
}

function isStaleSubmitted(assetUpdatedAt: string | undefined, entry: AssetMockupEntry | undefined, nowMs: number): boolean {
  if (!entry) return false;
  if (entry.status !== 'submitted') return false;
  const candidates = [assetUpdatedAt, entry.updatedAt, entry.submittedAt];
  for (const ts of candidates) {
    if (!ts) continue;
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed) && nowMs - parsed > STALE_SUBMITTED_MS) {
      return true;
    }
  }
  // If we have no timestamps at all, treat as stale to allow retry.
  return candidates.every((ts) => !ts);
}

function isStaleRendering(assetUpdatedAt: string | undefined, entry: AssetMockupEntry | undefined, nowMs: number): boolean {
  if (!entry) return false;
  if (entry.status !== 'rendering') return false;
  const candidates = [assetUpdatedAt, entry.updatedAt, entry.submittedAt];
  for (const ts of candidates) {
    if (!ts) continue;
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed) && nowMs - parsed > STALE_RENDERING_MS) {
      return true;
    }
  }
  return candidates.every((ts) => !ts);
}

export function determineMissingVariants(
  asset: PetAsset,
  catalog: ProductDef[]
): VariantRequest[] {
  const missing: VariantRequest[] = [];
  const lookup = new Map<string, AssetMockupEntry>();
  if (asset.mockups) {
    for (const entry of Object.values(asset.mockups)) {
      if (!entry) continue;
      const key = entry.key || keyFor(entry.productId, entry.variantId);
      if (key) lookup.set(key, entry);
    }
  }

  // Build priority lookup from catalog (lower number = higher priority)
  const DEFAULT_PRIORITY = 100;
  const priorityLookup = new Map<string, number>();
  for (const product of catalog) {
    const productPriority = product.priority ?? DEFAULT_PRIORITY;
    for (const variant of product.variants || []) {
      const key = keyFor(product.id, variant.id);
      const variantPriority = variant.priority ?? productPriority;
      priorityLookup.set(key, variantPriority);
    }
  }

  const nowMs = Date.now();

  for (const product of catalog) {
    for (const variant of product.variants || []) {
      const k = keyFor(product.id, variant.id);
      const entry = lookup.get(k);
      if (!entry) {
        missing.push({ productId: product.id, variantId: variant.id });
        continue;
      }
      if (entry.status === 'failed') {
        missing.push({ productId: product.id, variantId: variant.id });
        continue;
      }
      if (entry.status === 'submitted' && isStaleSubmitted(asset.updatedAt, entry, nowMs)) {
        missing.push({ productId: product.id, variantId: variant.id });
        continue;
      }
      if (entry.status === 'rendering' && isStaleRendering(asset.updatedAt, entry, nowMs)) {
        missing.push({ productId: product.id, variantId: variant.id });
        continue;
      }
      // Check for complete without images - this is a data integrity issue that should be retried
      if (entry.status === 'complete' && !isComplete(entry)) {
        missing.push({ productId: product.id, variantId: variant.id });
        continue;
      }
      // Do not re-enqueue active rendering or truly complete entries.
    }
  }

  // Sort by priority (lower number = higher priority, processed first)
  missing.sort((a, b) => {
    const keyA = keyFor(a.productId, a.variantId);
    const keyB = keyFor(b.productId, b.variantId);
    return (priorityLookup.get(keyA) ?? DEFAULT_PRIORITY) - (priorityLookup.get(keyB) ?? DEFAULT_PRIORITY);
  });

  return missing;
}
