import { getCosmos } from './cosmos';

export type PrintfulFileConfig = {
  type?: string;
  placement?: string;
  orientation?: string;
  useCartAsset?: boolean;
  url?: string;
  filename?: string;
  productTemplateId?: number;
  position?: {
    area_width?: number;
    area_height?: number;
    width?: number;
    height?: number;
    top?: number;
    left?: number;
  };
};

export type PrintfulOptionConfig = {
  id: string;
  value: string | number | boolean;
};

export type PrintfulVariantConfig = {
  variantId: number;
  productTemplateId?: number;
  files?: PrintfulFileConfig[];
  options?: PrintfulOptionConfig[];
};

export type LocalMockupArea = {
  width: number;
  height: number;
  top: number;
  left: number;
};

export type LocalMockupRenderer = 'tshirt-v1' | 'framed-print-v1' | 'sticker-v1';

export type LocalMockupConfig = {
  renderer?: LocalMockupRenderer;
  baseBlobName: string;
  maskBlobName: string;
  shadingBlobName?: string;
  overlayBlobName?: string;
  maskType?: 'luma' | 'alpha';
  resizeFit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside';
  allowEnlargement?: boolean;
  maskFeather?: number;
  maskThreshold?: number;
  outputWidth?: number;
  outputHeight?: number;
  designArea?: LocalMockupArea;
};

export type Variant = {
  id: string;
  label: string;
  price: number; // stored in cents
  description?: string;
  media?: { thumbnailUrl?: string; mockupUrl?: string };
  printful?: PrintfulVariantConfig;
  localMockup?: LocalMockupConfig;
  mockupProvider?: 'printful' | 'local';
  // Lower number = higher mockup generation priority. Overrides product-level priority.
  priority?: number;
};

export type ProductDef = {
  id: string;
  name: string;
  type?: string;
  description?: string;
  currency?: string;
  basePrice?: number;
  imageUrl?: string;
  printfulProductId?: number;
  defaultFiles?: PrintfulFileConfig[];
  localMockup?: LocalMockupConfig;
  mockupProvider?: 'printful' | 'local';
  // When true, all variants share a single mockup (rendered once, reused).
  // Use for products where variants only differ by size, not appearance.
  sharedMockup?: boolean;
  // Lower number = higher mockup generation priority. Default: 100.
  // Used to control which product mockups are generated first in the queue.
  priority?: number;
  variants: Variant[];
};

export type CatalogDoc = {
  id: string;
  products: ProductDef[];
  currency?: string;
  updatedAt?: string;
};

let cached: { products: ProductDef[]; currency?: string } | null = null;

export async function getCatalog(): Promise<ProductDef[]> {
  if (cached) return cached.products;

  const { database } = await getCosmos();
  const container = database.container('catalog');
  try {
    const { resource } = await container.item('default', 'default').read<CatalogDoc>();
    if (resource?.products?.length) {
      cached = { products: resource.products, currency: resource.currency };
      return resource.products;
    }
    cached = { products: [], currency: resource?.currency };
    return [];
  } catch (err: any) {
    console.warn('[catalog] read failed', err?.message || err);
  }

  cached = { products: [], currency: undefined };
  return [];
}

export async function refreshCatalogCache(force = false) {
  if (force) cached = null;
  const current = await getCatalog();
  return current;
}

export async function findProduct(productId: string): Promise<ProductDef | null> {
  const list = await getCatalog();
  return list.find((p) => p.id === productId) ?? null;
}

export async function findProductVariant(productId: string, variantId: string): Promise<{ product: ProductDef; variant: Variant } | null> {
  const product = await findProduct(productId);
  if (!product) return null;
  const variant = product.variants.find((v) => v.id === variantId) ?? null;
  if (!variant) return null;
  return { product, variant };
}
