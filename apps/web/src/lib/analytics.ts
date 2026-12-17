/**
 * Google Analytics 4 event tracking utilities for product engagement.
 * Events are only sent if the user has consented to analytics cookies.
 */

type GtagFunction = (...args: any[]) => void;

function getGtag(): GtagFunction | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  if (typeof w.gtag !== 'function') return null;
  // Check if analytics has been configured (user consented)
  const id = process.env.EXPO_PUBLIC_GA_MEASUREMENT_ID;
  if (!id || !w.__googleTagConfigured?.[id]) return null;
  return w.gtag;
}

/**
 * Track when a product tile becomes visible in the viewport.
 */
export function trackProductImpression(params: {
  productId: string;
  productName: string;
  variantId?: string;
  variantLabel?: string;
  price?: number;
  listName?: string;
  index?: number;
}) {
  const gtag = getGtag();
  if (!gtag) return;

  gtag('event', 'view_item_list', {
    item_list_name: params.listName || 'store',
    items: [
      {
        item_id: params.productId,
        item_name: params.productName,
        item_variant: params.variantId,
        price: params.price,
        index: params.index,
      },
    ],
  });
}

/**
 * Track when user opens the product detail modal.
 */
export function trackProductDetailView(params: {
  productId: string;
  productName: string;
  variantId?: string;
  variantLabel?: string;
  price?: number;
  assetId?: string;
}) {
  const gtag = getGtag();
  if (!gtag) return;

  gtag('event', 'view_item', {
    currency: 'USD',
    value: params.price,
    items: [
      {
        item_id: params.productId,
        item_name: params.productName,
        item_variant: params.variantId,
        price: params.price,
      },
    ],
    // Custom dimensions
    asset_id: params.assetId,
  });
}

/**
 * Track how long user spent viewing product details.
 * Call this when the detail modal closes.
 */
export function trackProductDetailDuration(params: {
  productId: string;
  productName: string;
  variantId?: string;
  durationMs: number;
}) {
  const gtag = getGtag();
  if (!gtag) return;

  // Only track meaningful durations (> 500ms, < 10 minutes)
  if (params.durationMs < 500 || params.durationMs > 600000) return;

  gtag('event', 'timing_complete', {
    name: 'product_detail_view',
    value: Math.round(params.durationMs),
    event_category: 'engagement',
    event_label: `${params.productId}:${params.variantId || 'default'}`,
  });

  // Also send as a custom event for easier reporting
  gtag('event', 'product_detail_engagement', {
    product_id: params.productId,
    product_name: params.productName,
    variant_id: params.variantId,
    view_duration_ms: Math.round(params.durationMs),
    view_duration_seconds: Math.round(params.durationMs / 1000),
  });
}

/**
 * Track when user changes variant selection.
 */
export function trackVariantSelect(params: {
  productId: string;
  productName: string;
  variantId: string;
  variantLabel: string;
  price?: number;
}) {
  const gtag = getGtag();
  if (!gtag) return;

  gtag('event', 'select_item', {
    item_list_name: 'product_variants',
    items: [
      {
        item_id: params.productId,
        item_name: params.productName,
        item_variant: params.variantId,
        price: params.price,
      },
    ],
  });
}

/**
 * Track add to cart events.
 */
export function trackAddToCart(params: {
  productId: string;
  productName: string;
  variantId: string;
  variantLabel?: string;
  price: number;
  assetId?: string;
  source?: 'store_tile' | 'detail_modal' | 'preview_page';
}) {
  const gtag = getGtag();
  if (!gtag) return;

  gtag('event', 'add_to_cart', {
    currency: 'USD',
    value: params.price,
    items: [
      {
        item_id: params.productId,
        item_name: params.productName,
        item_variant: params.variantId,
        price: params.price,
        quantity: 1,
      },
    ],
    // Custom dimensions
    asset_id: params.assetId,
    add_to_cart_source: params.source,
  });
}

/**
 * Track when mockups finish loading (useful for understanding wait times).
 */
export function trackMockupsLoaded(params: {
  assetId: string;
  productCount: number;
  loadTimeMs: number;
}) {
  const gtag = getGtag();
  if (!gtag) return;

  gtag('event', 'mockups_loaded', {
    asset_id: params.assetId,
    product_count: params.productCount,
    load_time_ms: Math.round(params.loadTimeMs),
  });
}

/**
 * Track share button clicks.
 */
export function trackShare(params: {
  method: 'facebook' | 'reddit' | 'x' | 'copy';
  contentType: 'cartoon';
  itemId?: string;
}) {
  const gtag = getGtag();
  if (!gtag) return;

  gtag('event', 'share', {
    method: params.method,
    content_type: params.contentType,
    item_id: params.itemId,
  });
}
