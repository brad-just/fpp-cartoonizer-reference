import { resolveApiBase } from './api.base';
import { buildAuthHeaders } from './session';

const headersBase = async () => ({
  'content-type': 'application/json',
  ...(await buildAuthHeaders()),
});
export const API_BASE = resolveApiBase();

/** Types the Store screen imports */
export type Variant    = { id: string; label: string; price: number };  // UI expects DOLLARS
export type DescriptionBlock =
  | { type?: 'paragraph'; text?: string }
  | { type?: 'list'; items?: string[] }
  | { type?: 'heading'; text?: string };
export type ProductDef = {
  id: string;
  name: string;
  description?: string;
  descriptionBlocks?: DescriptionBlock[];
  variants: Variant[];
};
export type Catalog = { products: ProductDef[] };
export type MockupVariantStatus = 'rendering' | 'submitted' | 'complete' | 'failed';
export type MockupBatchStatus = 'pending' | 'processing' | 'complete' | 'partial' | 'failed';
export type MockupVariant = {
  key: string;
  productId: string;
  variantId: string;
  status: MockupVariantStatus;
  placeholderUrl?: string | null;
  imageUrls?: string[];
  imageBlobNames?: string[];
  imageContainer?: string;
  updatedAt: string;
  completedAt?: string;
  submittedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  attempts?: number;
  failureCount?: number;
};
export type MockupBatch = {
  batchId: string;
  status: MockupBatchStatus;
  cartoonAssetId: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  requestedVariants: string[];
  products: MockupVariant[];
};
export type MockupBatchResponse = {
  batch: MockupBatch;
  pollAfterSeconds?: number;
};

export type StoreMockupVariant = {
  key: string;
  productId: string;
  variantId: string;
  status: MockupVariantStatus;
  placeholderUrl?: string | null;
  imageUrls?: string[];
  imageBlobNames?: string[];
  imageContainer?: string;
  updatedAt?: string;
  completedAt?: string;
  submittedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  failureCount?: number;
};

export type StoreAsset = {
  assetId: string;
  petId: string;
  petName?: string;
  species?: string;
  type?: string;
  assetUrl?: string;
  viewUrl?: string;
  updatedAt?: string;
  createdAt?: string;
  mockups: StoreMockupVariant[];
};

export type StoreScopeResponse = {
  assets: StoreAsset[];
  nextCursor?: string | null;
};

export type StoreMockupQueueResult = {
  assetId: string;
  enqueued: boolean;
  reason?: string;
};

export type CartItem = {
  id: string;
  productId: string;
  variant: string;
  title: string;
  price: number;  // cents
  qty: number;
  assetUrl?: string;
  metadata?: any;
};
export type CartSummary = {
  currency: string;
  subtotal: number;
  tax: number;
  shipping: number;
  discount?: number;
  total: number;
};
export type CartDoc = {
  id: string;
  accountId: string;
  items: CartItem[];
  summary: CartSummary;
  pricing?: {
    source?: 'catalog' | 'estimate' | 'manual';
    expiresAt?: string | null;
    printfulCost?: { currency?: string; subtotal?: number; shipping?: number; tax?: number; total?: number } | null;
  } | null;
  paymentIntentId?: string | null;
  updatedAt: string;
  lockedOrderId?: string | null;
};


/** Build absolute URL from a path like '/catalog' */
function apiUrl(path: string): string {
  const base = resolveApiBase();
  if (!base) throw new Error("Missing apiBase (expo.extra.apiBase)");
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${base}${p}`;
}

/** Normalize to DOLLARS (convert cents → dollars when prices are integers) */
function normalize(list: ProductDef[]): ProductDef[] {
  return list.map(p => {
    const prices = (p.variants || []).map(v => Number(v.price));
    const looksLikeCents =
      prices.length > 0 &&
      prices.every(n => Number.isFinite(n) && Math.floor(n) === n);

    return {
      id: String(p.id),
      name: String(p.name),
      description: typeof p.description === 'string' ? p.description : undefined,
      descriptionBlocks: Array.isArray(p.descriptionBlocks) ? p.descriptionBlocks : undefined,
      variants: (p.variants || []).map(v => {
        const n = Number(v.price);
        const dollars = looksLikeCents ? n / 100 : n;
        return { id: String(v.id), label: String(v.label), price: Number.isFinite(dollars) ? dollars : 0 };
      }),
    };
  });
}

/** Load product catalog from Cosmos "catalog" container (default shop). */
export async function fetchCatalog(): Promise<ProductDef[]> {
  const path = "/shop/catalog" 

  try {
    const res = await fetch(apiUrl(path), {
      method: "GET",
      cache: "no-store" as any,
      headers: await headersBase(),
    });
    const data = await res.json();
    const items = data.products as ProductDef[];
    if (items.length) {
      const out = normalize(items);
      return out;
    }
  } catch (e) {
    if (__DEV__) console.log("[store] catalog attempt failed", path, String((e as any)?.message || e));
    // try next candidate
  }

  throw new Error('catalog_unavailable');
}

export async function fetchStoreAssetMockups(assetId: string): Promise<StoreScopeResponse> {
  const res = await fetch(apiUrl(`/store/assets/${encodeURIComponent(assetId)}`), {
    method: 'GET',
    cache: 'no-store' as any,
    headers: await headersBase(),
  });
  if (!res.ok) throw new Error(`store_asset ${res.status}`);
  return res.json();
}

export async function fetchStorePetMockups(
  petId: string,
  options?: { cursor?: string | null; limit?: number }
): Promise<StoreScopeResponse> {
  const params = new URLSearchParams();
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.cursor) params.set('cursor', options.cursor);
  const qs = params.toString();
  const res = await fetch(apiUrl(`/store/pets/${encodeURIComponent(petId)}/mockups${qs ? `?${qs}` : ''}`), {
    method: 'GET',
    cache: 'no-store' as any,
    headers: await headersBase(),
  });
  if (!res.ok) throw new Error(`store_pet ${res.status}`);
  return res.json();
}

export async function fetchStoreGlobalMockups(options?: {
  cursor?: string | null;
  limit?: number;
}): Promise<StoreScopeResponse> {
  const params = new URLSearchParams();
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.cursor) params.set('cursor', options.cursor);
  const qs = params.toString();
  const res = await fetch(apiUrl(`/store/mockups${qs ? `?${qs}` : ''}`), {
    method: 'GET',
    cache: 'no-store' as any,
    headers: await headersBase(),
  });
  if (!res.ok) throw new Error(`store_global ${res.status}`);
  return res.json();
}

export async function requestStoreMockups(assetIds: string[]): Promise<{ results: StoreMockupQueueResult[] }> {
  if (!assetIds.length) return { results: [] };
  const res = await fetch(apiUrl('/store/mockups/queue'), {
    method: 'POST',
    headers: await headersBase(),
    body: JSON.stringify({ assetIds }),
  });
  if (!res.ok) throw new Error(`store_queue ${res.status}`);
  return res.json();
}

export async function getCart(): Promise<CartDoc> {
  const res = await fetch(apiUrl('/cart'), { headers: await headersBase() });
  if (!res.ok) throw new Error(`cart ${res.status}`);
  return res.json();
}

export async function addCartItem(item: Omit<CartItem,'id'|'qty'> & { qty?: number }): Promise<CartDoc> {
  const payload = {
    productId: item.productId,
    variant: item.variant,
    assetUrl: item.assetUrl,
    qty: item.qty,
    metadata: item.metadata,
  };
  const res = await fetch(apiUrl('/cart/items'), { method:'POST', headers: await headersBase(), body: JSON.stringify(payload) });
  if (!res.ok) throw new Error(`add ${res.status}`);
  return res.json();
}
export async function setQty(id: string, qty: number): Promise<CartDoc> {
  const res = await fetch(apiUrl(`/cart/items/${encodeURIComponent(id)}`), { method:'PATCH', headers: await headersBase(), body: JSON.stringify({ qty }) });
  if (!res.ok) throw new Error(`qty ${res.status}`);
  return res.json();
}
export async function removeItem(id: string): Promise<CartDoc> {
  const res = await fetch(apiUrl(`/cart/items/${encodeURIComponent(id)}`), { method:'DELETE', headers: await headersBase() });
  if (!res.ok) throw new Error(`del ${res.status}`);
  return res.json();
}

export type PaymentIntentInit = {
  clientSecret: string;
  publishableKey: string;
  paymentIntentId: string;
  currency: string;
  amount: number;
};

export async function createPaymentIntent(payload?: { paymentIntentId?: string; customerEmail?: string | null }): Promise<PaymentIntentInit> {
  const res = await fetch(apiUrl('/checkout/payment-intent'), {
    method: 'POST',
    headers: {
      ...(await headersBase()),
    },
    body: JSON.stringify({
      paymentIntentId: payload?.paymentIntentId,
      customerEmail: payload?.customerEmail,
    }),
  });
  if (!res.ok) throw new Error(`payment_intent ${res.status}`);
  return res.json();
}

type MockupProductInput = { productId: string; variantId: string };

export async function createMockupBatch(
  cartoonAssetId: string,
  products: MockupProductInput[],
  options?: { pushToken?: string | null }
): Promise<MockupBatchResponse> {
  if (!cartoonAssetId) throw new Error('cartoonAssetId required');
  if (!products.length) throw new Error('products required');
  const res = await fetch(apiUrl('/mockups'), {
    method: 'POST',
    headers: await headersBase(),
    body: JSON.stringify({
      cartoonAssetId,
      products,
      pushToken: options?.pushToken ?? undefined,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`mockups_create ${res.status} ${text || ''}`.trim());
  }
  return res.json();
}

export async function getMockupBatch(batchId: string): Promise<MockupBatchResponse> {
  if (!batchId) throw new Error('batchId required');
  const res = await fetch(apiUrl(`/mockups/${encodeURIComponent(batchId)}`), {
    headers: await headersBase(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`mockups_get ${res.status} ${text || ''}`.trim());
  }
  return res.json();
}

export async function fetchMockupsForAsset(cartoonAssetId: string): Promise<MockupBatchResponse | null> {
  if (!cartoonAssetId) throw new Error('cartoonAssetId required');
  const res = await fetch(apiUrl(`/mockups/assets/${encodeURIComponent(cartoonAssetId)}`), {
    headers: await headersBase(),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`mockups_asset ${res.status} ${text || ''}`.trim());
  }
  return res.json();
}
