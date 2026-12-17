import * as React from 'react';
import { listOrders as fetchOrders, updateOrderShippingSaved } from '@/lib/ordersApi';
import { API_BASE } from '@/lib/api.extra';

type Numeric = number | string | null | undefined;

export type OrderLineItem = {
  id: string;
  title: string;
  qty: number;
  unitPrice: number;
  imageUrl?: string;
  previewUrl?: string;
  imageUrls?: string[];
  imageBlobName?: string;
  imageBlobNames?: string[];
  imageContainer?: string;
  metadata?: Record<string, any> | null;
};

export type OrderTotals = {
  subtotal: number;
  tax: number;
  shipping: number;
  discount?: number;
  total: number;
};

export type OrderAddress = {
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

export type OrderShipment = {
  carrier?: string;
  service?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  status?: string;
  shippedAt?: string;
  estimatedDelivery?: string;
  shippo?: {
    status?: string;
    substatus?: string;
    statusDate?: string;
    eta?: string;
    trackingNumber?: string;
    location?: {
      city?: string;
      state?: string;
      zip?: string;
      country?: string;
    };
  };
  deliveredAt?: string;
};

export type OrderReturnItem = {
  lineItemId: string;
  quantity: number;
  note?: string;
};

export type OrderReturn = {
  id: string;
  reason: string;
  note?: string;
  status: 'requested' | 'label_created' | 'in_transit' | 'received' | 'completed' | 'canceled';
  createdAt: string;
  updatedAt?: string;
  attachments?: Array<{ blobName: string; url?: string }>;
  items: OrderReturnItem[];
  label?: {
    carrier?: string;
    trackingNumber?: string;
    labelUrl?: string;
    shippoObjectId?: string;
  };
  refundId?: string | null;
};

export type Order = {
  id: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
  totals: OrderTotals;
  lineItems: OrderLineItem[];
  shippingAddress?: OrderAddress;
  shipments?: OrderShipment[];
  estimatedDelivery?: string;
  currency?: string;
  printfulStatus?: string;
  tags?: string[];
  testOrder?: boolean;
  latestShipment?: OrderShipment | null;
  paymentCapturedAt?: string;
  paymentIntentId?: string | null;
  refunds?: Array<{ id: string; amount: number; currency?: string; status?: string; processedAt?: string; reason?: string }>;
  returns?: OrderReturn[];
  deliveredAt?: string;
  returnEligible?: boolean;
  returnWindowClosesAt?: string;
};

type OrdersContextValue = {
  orders: Order[];
  lastPlacedOrderId: string | null;
  addOrder(order: Order): void;
  upsertOrder(order: Order): void;
  hydrateOrders(list: Order[]): void;
  getOrder(id: string): Order | undefined;
  detailsVisible: boolean;
  activeOrderId: string | null;
  activeOrder: Order | null;
  openDetails(orderId: string): void;
  closeDetails(): void;
  refresh(): Promise<void>;
  loading: boolean;
  ready: boolean;
  loadMore(): Promise<void>;
  loadingMore: boolean;
  hasMore: boolean;
  setShippingSaved(orderId: string, saved: boolean): Promise<Order>;
};

const OrdersContext = React.createContext<OrdersContextValue | null>(null);

function cents(input: Numeric, fallback = 0): number {
  const num = Number(input ?? fallback);
  return Number.isFinite(num) ? Math.round(num) : fallback;
}

function toIsoMaybe(value: any): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  if (typeof value === 'number') {
    const millis = value > 10_000_000_000 ? value : value * 1000;
    const parsed = new Date(millis);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return undefined;
}

function buildTotals(raw: any): OrderTotals {
  return {
    subtotal: cents(raw?.subtotal ?? raw?.subTotal, 0),
    tax: cents(raw?.tax, 0),
    shipping: cents(raw?.shipping, 0),
    discount: raw?.discount != null ? cents(raw.discount, 0) : undefined,
    total: cents(raw?.total ?? raw?.grandTotal ?? raw?.amount, 0),
  };
}

function normalizeItems(rawItems: any[] | undefined | null): OrderLineItem[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems.map((item, idx) => ({
    id: String(item?.id ?? item?.externalId ?? `line_${idx}`),
    title: String(item?.title ?? item?.name ?? 'Item'),
    qty: Math.max(1, Number(item?.qty ?? item?.quantity ?? 1) || 1),
    unitPrice: cents(item?.unitPrice ?? item?.price ?? item?.amount, 0),
    imageUrl: normalizeItemImageUrl(item),
    metadata: item?.metadata && typeof item.metadata === 'object' ? item.metadata : null,
  }));
}

function normalizeItemImageUrl(item: any): string | undefined {
  const fallback = typeof item?.assetUrl === 'string' ? item.assetUrl : undefined;
  const previewUrl = typeof item?.previewUrl === 'string' ? item.previewUrl : undefined;

  const directList = Array.isArray(item?.imageUrls)
    ? item.imageUrls.filter((u: any) => typeof u === 'string' && u.trim())
    : undefined;
  if (directList?.length) {
    return directList[0]!.trim();
  }

  const explicitBlobName =
    typeof item?.imageBlobName === 'string'
      ? item.imageBlobName
      : Array.isArray(item?.imageBlobNames) && item.imageBlobNames.length
      ? item.imageBlobNames.find((name: any) => typeof name === 'string' && name.trim())
      : undefined;
  const explicitContainer =
    typeof item?.imageContainer === 'string' ? item.imageContainer : undefined;

  if (explicitBlobName) {
    return buildImagesUrl(explicitBlobName, explicitContainer);
  }

  const rawPreview = item?.previewUrl ?? item?.preview_url;
  const preview = typeof rawPreview === 'string' ? rawPreview : undefined;

  const rawPrincipalPipeline = item?.images ?? item?.imageUrls;
  if (Array.isArray(rawPrincipalPipeline) && rawPrincipalPipeline.length) {
    const first = rawPrincipalPipeline.find((u: any) => typeof u === 'string' && u.trim());
    if (first) return first.trim();
  }

  const blobName = typeof item?.imageBlobName === 'string'
    ? item.imageBlobName
    : typeof item?.image_blob_name === 'string'
    ? item.image_blob_name
    : undefined;

  const container = typeof item?.imageContainer === 'string'
    ? item.imageContainer
    : typeof item?.image_container === 'string'
    ? item.image_container
    : undefined;

  const fromPreviewInfo = extractBlobInfo(preview);
  const fromFallbackInfo = extractBlobInfo(fallback);

  const finalBlob =
    explicitBlobName ??
    blobName ??
    fromPreviewInfo.blobName ??
    fromFallbackInfo.blobName;
  const finalContainer =
    explicitContainer ??
    container ??
    fromPreviewInfo.container ??
    fromFallbackInfo.container;

  if (finalBlob) {
    return buildImagesUrl(finalBlob, finalContainer);
  }

  return preview ?? previewUrl ?? fallback;
}

function buildImagesUrl(blobName: string, container?: string): string {
  const base = API_BASE.replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('blob', blobName);
  if (container) params.set('container', container);
  return `${base}/images?${params.toString()}`;
}

function extractBlobInfo(url?: string): { blobName?: string; container?: string } {
  if (!url) return {};
  try {
    const parsed = new URL(url);
    const blobParam = parsed.searchParams.get('blob');
    const containerParam = parsed.searchParams.get('container') ?? parsed.searchParams.get('c');
    if (blobParam) {
      return {
        blobName: decodeURIComponent(blobParam),
        container: containerParam ? decodeURIComponent(containerParam) : undefined,
      };
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const [containerSeg, ...rest] = segments;
      return {
        container: decodeURIComponent(containerSeg),
        blobName: decodeURIComponent(rest.join('/')),
      };
    }
  } catch {
    const blobMatch = /[?&]blob=([^&]+)/.exec(url);
    const containerMatch = /[?&](?:container|c)=([^&]+)/.exec(url);
    if (blobMatch) {
      return {
        blobName: decodeURIComponent(blobMatch[1]),
        container: containerMatch ? decodeURIComponent(containerMatch[1]) : undefined,
      };
    }
    const stripped = url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '');
    const segments = stripped.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const [containerSeg, ...rest] = segments;
      return {
        container: decodeURIComponent(containerSeg),
        blobName: decodeURIComponent(rest.join('/')),
      };
    }
  }
  return {};
}

function normalizeShipment(shipment: any): OrderShipment | null {
  if (!shipment || typeof shipment !== 'object') return null;
  const trackingNumber = shipment?.tracking_number ?? shipment?.trackingNumber;
  const trackingUrl = shipment?.tracking_url ?? shipment?.trackingUrl;
  const shippedAt = shipment?.shipped_at ?? shipment?.shippedAt ?? shipment?.created;
  const estimated = shipment?.estimated_delivery ?? shipment?.estimatedDelivery ?? shipment?.eta;
  const shippo = shipment?.shippo ?? shipment?.trackingStatus ?? undefined;
  const shippoStatus = shippo?.status ? String(shippo.status).toUpperCase() : undefined;
  const shippoEta = toIsoMaybe(shippo?.eta ?? shippo?.estimatedDelivery ?? shippo?.estimated_delivery);
  const shippoStatusDate = toIsoMaybe(shippo?.statusDate ?? shippo?.status_date);
  const shippoStructured = shippo
    ? {
        status: shippoStatus,
        substatus: shippo?.substatus ?? undefined,
        statusDate: shippoStatusDate,
        eta: shippoEta,
        location: shippo?.location,
        trackingNumber: shippo?.trackingNumber ?? shippo?.tracking_number ?? undefined,
      }
    : undefined;

  return {
    carrier: shipment?.carrier,
    service: shipment?.service,
    trackingNumber: typeof trackingNumber === 'string' ? trackingNumber : undefined,
    trackingUrl: typeof trackingUrl === 'string' ? trackingUrl : undefined,
    status: shippoStatus ?? shipment?.status,
    shippedAt: toIsoMaybe(shippedAt),
    estimatedDelivery: shippoEta ?? toIsoMaybe(estimated),
    shippo: shippoStructured,
    deliveredAt: toIsoMaybe(shipment?.deliveredAt ?? shipment?.delivered_at ?? shippoStatusDate),
  };
}

function buildShipments(raw: any): OrderShipment[] | undefined {
  const list = Array.isArray(raw) ? raw : raw?.shipments;
  if (!Array.isArray(list) || !list.length) return undefined;
  const normalized = list.map((shipment) => normalizeShipment(shipment)).filter(Boolean) as OrderShipment[];
  return normalized.length ? normalized : undefined;
}

function inferEta(raw: any, fallbackCreatedAt: string, latestShipment?: OrderShipment | null): string | undefined {
  const metadataEta = raw?.estimatedDelivery ?? raw?.metadata?.estimatedDelivery ?? raw?.eta;
  const eta = toIsoMaybe(metadataEta) ?? latestShipment?.estimatedDelivery;
  if (eta) return eta;

  const created = fallbackCreatedAt ? new Date(fallbackCreatedAt) : new Date();
  if (Number.isNaN(created.getTime())) {
    return undefined;
  }
  created.setDate(created.getDate() + 10);
  return created.toISOString();
}

function normalizeReturn(entry: any): OrderReturn | null {
  if (!entry || typeof entry !== 'object') return null;
  const items = Array.isArray(entry.items)
    ? entry.items.map((item: any) => ({
        lineItemId: String(item?.lineItemId ?? item?.line_item_id ?? ''),
        quantity: Math.max(1, Number(item?.quantity ?? 1) || 1),
        note: item?.note ?? undefined,
      }))
    : [];
  return {
    id: String(entry.id ?? `ret_${Date.now()}`),
    reason: String(entry.reason ?? 'Return'),
    note: entry.note ?? undefined,
    status: (entry.status ?? 'requested') as OrderReturn['status'],
    createdAt: toIsoMaybe(entry.createdAt) ?? new Date().toISOString(),
    updatedAt: toIsoMaybe(entry.updatedAt) ?? undefined,
    attachments: Array.isArray(entry.attachments) ? entry.attachments.map((a: any) => ({
      blobName: String(a?.blobName ?? ''),
      url: typeof a?.url === 'string' ? a.url : undefined,
    })) : undefined,
    items,
    label: entry.label
      ? {
          carrier: entry.label.carrier,
          trackingNumber: entry.label.trackingNumber ?? entry.label.tracking_number,
          labelUrl:
            entry.label.labelUrl ??
            entry.label.label_url ??
            (entry.label as any)?.label_file ??
            (entry.label as any)?.url,
          shippoObjectId: entry.label.shippoObjectId ?? entry.label.shippo_object_id,
        }
      : undefined,
    refundId: entry.refundId ?? entry.refund_id ?? null,
  };
}

function determineDeliveredAt(shipments?: OrderShipment[]): string | undefined {
  if (!shipments?.length) return undefined;
  const delivered = shipments
    .map((s) => s?.deliveredAt || s?.shippo?.statusDate)
    .filter(Boolean)
    .sort();
  return delivered[0];
}

function resolveReturnWindow(deliveredAt: string | undefined, shipments?: OrderShipment[]): { windowStart?: string; windowEnd?: string } {
  if (deliveredAt) {
    const deliveredMs = new Date(deliveredAt).getTime();
    if (Number.isFinite(deliveredMs)) {
      return {
        windowStart: new Date(deliveredMs).toISOString(),
        windowEnd: new Date(deliveredMs + 30 * 24 * 60 * 60 * 1000).toISOString(),
      };
    }
  }

  let latestShippedMs = 0;
  if (shipments?.length) {
    for (const shipment of shipments) {
      const shippedAt = toIsoMaybe((shipment as any)?.shippedAt ?? (shipment as any)?.shipped_at);
      if (!shippedAt) continue;
      const shippedMs = new Date(shippedAt).getTime();
      if (Number.isFinite(shippedMs) && shippedMs > latestShippedMs) {
        latestShippedMs = shippedMs;
      }
    }
  }

  if (!latestShippedMs) return {};

  return {
    windowStart: new Date(latestShippedMs + 5 * 24 * 60 * 60 * 1000).toISOString(),
    windowEnd: new Date(latestShippedMs + 35 * 24 * 60 * 60 * 1000).toISOString(),
  };
}

function hasReturnableQuantities(raw: any, returns?: OrderReturn[]): boolean {
  const lineItems: any[] = Array.isArray(raw?.lineItems ?? raw?.items) ? raw.lineItems ?? raw.items : [];
  if (!lineItems.length) return false;

  const remaining = new Map<string, number>();
  for (const item of lineItems) {
    const id = String(item?.id ?? item?.lineItemId ?? item?.line_item_id ?? '');
    if (!id) continue;
    const qty = Math.max(1, Number(item?.qty ?? item?.quantity ?? 1) || 1);
    remaining.set(id, qty);
  }

  for (const ret of returns ?? []) {
    if (ret.status === 'canceled') continue;
    for (const item of ret.items ?? []) {
      const current = remaining.get(item.lineItemId);
      if (current !== undefined) {
        remaining.set(item.lineItemId, Math.max(0, current - item.quantity));
      }
    }
  }

  return Array.from(remaining.values()).some((qty) => qty > 0);
}
export function normalizeOrder(raw: any): Order {
  const createdAt = typeof raw?.createdAt === 'string' ? raw.createdAt : new Date().toISOString();
  const shipments = buildShipments(raw?.shipments ?? raw?.printful?.raw?.shipments);
  const latestShipment = normalizeShipment(raw?.latestShipment) ?? shipments?.[0] ?? null;
  const returns = Array.isArray(raw?.returns)
    ? raw.returns.map((entry: any) => normalizeReturn(entry)).filter(Boolean)
    : undefined;
  const deliveredAt = toIsoMaybe(raw?.deliveredAt) ?? determineDeliveredAt(shipments);
  const returnWindow = resolveReturnWindow(deliveredAt, shipments);
  const returnWindowClosesAt = returnWindow.windowEnd;
  const hasReturnable = hasReturnableQuantities(raw, returns);
  const returnEligible = Boolean(
    returnWindow.windowStart &&
      returnWindow.windowEnd &&
      Date.now() >= new Date(returnWindow.windowStart).getTime() &&
      Date.now() <= new Date(returnWindow.windowEnd).getTime() &&
      hasReturnable
  );
  const shippingAddressRaw = raw?.shippingAddress ?? raw?.shipping_address ?? undefined;
  const legacySaved = typeof raw?.shippingSaved === 'boolean' ? raw.shippingSaved : undefined;
  const shippingAddress = shippingAddressRaw
    ? {
        ...shippingAddressRaw,
        saved: Boolean(shippingAddressRaw.saved ?? legacySaved),
      }
    : undefined;
  return {
    id: String(raw?.id ?? raw?.orderId ?? raw?.order_id ?? `ord_${Date.now()}`),
    status: String(raw?.status ?? raw?.printful?.status ?? 'processing'),
    createdAt,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
    totals: buildTotals(raw?.totals ?? raw?.summary ?? raw),
    lineItems: normalizeItems(raw?.lineItems ?? raw?.items ?? []),
    shippingAddress,
    shipments,
    estimatedDelivery: inferEta(raw, createdAt, latestShipment),
    currency: typeof raw?.currency === 'string' ? raw.currency : raw?.totals?.currency,
    printfulStatus:
      typeof raw?.printful?.status === 'string'
        ? raw.printful.status
        : typeof raw?.printfulStatus === 'string'
        ? raw.printfulStatus
        : undefined,
    tags: Array.isArray(raw?.tags) ? raw.tags.map(String) : undefined,
    testOrder: Boolean(raw?.testOrder),
    latestShipment,
    paymentCapturedAt: typeof raw?.paymentCapturedAt === 'string' ? raw.paymentCapturedAt : undefined,
    paymentIntentId:
      typeof raw?.paymentIntentId === 'string'
        ? raw.paymentIntentId
        : typeof raw?.payment_intent_id === 'string'
        ? raw.payment_intent_id
        : null,
    refunds: Array.isArray(raw?.refunds) ? raw.refunds : undefined,
    returns,
    deliveredAt,
    returnEligible,
    returnWindowClosesAt,
  };
}

function sortOrders(list: Order[]): Order[] {
  return [...list].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function OrdersProvider({ children }: { children: React.ReactNode }) {
  const [orders, setOrders] = React.useState<Order[]>([]);
  const [lastPlacedOrderId, setLastPlacedOrderId] = React.useState<string | null>(null);
  const [activeOrderId, setActiveOrderId] = React.useState<string | null>(null);
  const [detailsVisible, setDetailsVisible] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const loadingRef = React.useRef<Promise<void> | null>(null);
  const loadMoreRef = React.useRef<Promise<void> | null>(null);

  const applyHydrated = React.useCallback((list: Order[]) => {
    const sorted = sortOrders(list);
    setOrders(sorted);
    setLastPlacedOrderId(sorted[0]?.id ?? null);
  }, []);

  const upsertOrder = React.useCallback((order: Order) => {
    setOrders((prev) => {
      const next = [...prev];
      const idx = next.findIndex((o) => o.id === order.id);
      if (idx >= 0) {
        next[idx] = { ...next[idx], ...order };
      } else {
        next.unshift(order);
      }
      return sortOrders(next);
    });
  }, []);

  const addOrder = React.useCallback(
    (order: Order) => {
      upsertOrder(order);
      setLastPlacedOrderId(order.id);
    },
    [upsertOrder]
  );

  const hydrateOrders = React.useCallback((list: Order[]) => {
    if (!Array.isArray(list)) return;
    applyHydrated(list);
  }, [applyHydrated]);

  const refresh = React.useCallback(async () => {
    if (loadingRef.current) return loadingRef.current;
    const promise = (async () => {
      try {
        setLoading(true);
        const { items: dataList, nextCursor: cursor } = await fetchOrders({ limit: 5 });
        const normalized = dataList.map((item) => normalizeOrder(item));
        applyHydrated(normalized);
        setNextCursor(cursor ?? null);
      } catch (err: any) {
        const message = err?.message || err;
        if (typeof message === 'string' && message.includes('orders 401')) {
          setOrders([]);
          setNextCursor(null);
        } else if (__DEV__) {
          console.warn('[orders] refresh failed', message);
        }
      } finally {
        setLoading(false);
        setReady(true);
        loadingRef.current = null;
      }
    })();
    loadingRef.current = promise;
    return promise;
  }, [applyHydrated]);

  React.useEffect(() => {
    refresh().catch(() => {});
  }, [refresh]);

  const loadMore = React.useCallback(async () => {
    if (!nextCursor) return Promise.resolve();
    if (loadMoreRef.current) return loadMoreRef.current;
    const promise = (async () => {
      try {
        setLoadingMore(true);
        const { items: more, nextCursor: cursor } = await fetchOrders({ cursor: nextCursor, limit: 5 });
        if (more.length) {
          const normalized = more.map((item) => normalizeOrder(item));
          setOrders((prev) => sortOrders([...prev, ...normalized]));
        }
        setNextCursor(cursor ?? null);
      } catch (err: any) {
        if (__DEV__) console.warn('[orders] load more failed', err?.message || err);
      } finally {
        setLoadingMore(false);
        loadMoreRef.current = null;
      }
    })();
    loadMoreRef.current = promise;
    return promise;
  }, [nextCursor]);

  const openDetails = React.useCallback((orderId: string) => {
    setActiveOrderId(orderId);
    setDetailsVisible(true);
  }, []);

  const closeDetails = React.useCallback(() => {
    setDetailsVisible(false);
  }, []);

  const activeOrder = React.useMemo(() => {
    if (!activeOrderId) return null;
    return orders.find((o) => o.id === activeOrderId) ?? null;
  }, [orders, activeOrderId]);

  const setShippingSaved = React.useCallback(
    async (orderId: string, saved: boolean) => {
      const response = await updateOrderShippingSaved(orderId, saved);
      const normalized = normalizeOrder(response);
      upsertOrder(normalized);
      return normalized;
    },
    [upsertOrder]
  );

  const contextValue = React.useMemo<OrdersContextValue>(
    () => ({
      orders,
      lastPlacedOrderId,
      addOrder,
      upsertOrder,
      hydrateOrders,
      getOrder: (id: string) => orders.find((o) => o.id === id),
      detailsVisible,
      activeOrderId,
      activeOrder,
      openDetails,
      closeDetails,
      refresh,
      loading,
      ready,
      loadMore,
      loadingMore,
      hasMore: !!nextCursor,
      setShippingSaved,
    }),
    [
      orders,
      lastPlacedOrderId,
      addOrder,
      upsertOrder,
      hydrateOrders,
      detailsVisible,
      activeOrderId,
      activeOrder,
      openDetails,
      closeDetails,
      refresh,
      loading,
      ready,
      loadMore,
      loadingMore,
      nextCursor,
      setShippingSaved,
    ]
  );

  return <OrdersContext.Provider value={contextValue}>{children}</OrdersContext.Provider>;
}

export function useOrders() {
  const ctx = React.useContext(OrdersContext);
  if (!ctx) {
    throw new Error('useOrders must be used within an OrdersProvider');
  }
  return ctx;
}
