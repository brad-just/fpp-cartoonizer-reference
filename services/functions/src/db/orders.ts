import { Container } from '@azure/cosmos';
import { getContainers } from '@petapp/common';
import type { LegalAcceptanceMarker } from '../legal/types';
import { checkReturnEligibility } from '../util/returnEligibility';

export type OrderStatus =
  | 'created'
  | 'payment_pending'
  | 'paid'
  | 'submitted'
  | 'in_fulfillment'
  | 'shipped'
  | 'delivered'
  | 'canceled'
  | 'failed'
  | 'on_hold';

export type OrderTimelineEntry = {
  at: string;
  state: OrderStatus | string;
  note?: string;
  source?: 'system' | 'stripe' | 'printful' | 'user';
};

export type OrderLineItem = {
  id: string;
  productId: string;
  variant: string;
  title: string;
  qty: number;
  unitPrice: number;
  assetUrl?: string;
  previewUrl?: string;
  imageUrls?: string[];
  imageBlobName?: string;
  imageBlobNames?: string[];
  imageContainer?: string;
  metadata?: any;
};

export type OrderShipment = {
  id?: number;
  carrier?: string;
  service?: string;
  status?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  shippedAt?: string;
  estimatedDelivery?: string;
  deliveredAt?: string;
  items?: Array<{ itemId: number; quantity: number }>;
  shippo?: {
    objectId?: string;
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
    raw?: any;
  };
};

export type ReturnRequest = {
  id: string;
  reason: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
  items?: Array<{ lineItemId: string; quantity: number; note?: string }>;
  attachments?: Array<{ blobName: string; url: string }>;
  status: 'requested' | 'label_created' | 'in_transit' | 'received' | 'completed' | 'canceled';
  label?: {
    carrier?: string;
    trackingNumber?: string;
    labelUrl?: string;
    shippoObjectId?: string;
  };
  refundId?: string | null;
};

export type OrderRefundStatus = 'pending' | 'succeeded' | 'failed';

export type OrderRefund = {
  id: string;
  amount: number;
  currency?: string;
  status: OrderRefundStatus;
  processedAt: string;
  reason?: string;
};

export type OrderDoc = {
  id: string;
  accountId: string;
  userId?: string;
  paymentIntentId?: string | null;
  paymentCapturedAt?: string | null;
  status: OrderStatus;
  currency: string;
  totals: {
    subtotal: number;
    tax: number;
    shipping: number;
    discount?: number;
    total: number;
  };
  printful?: {
    id?: number;
    externalId?: string;
    status?: string;
    costs?: {
      currency?: string;
      subtotal?: number;
      shipping?: number;
      tax?: number;
      discount?: number;
      total?: number;
    };
    raw?: any;
  } | null;
  printfulSyncedAt?: string | null;
  shippingAddress: {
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
  lineItems: OrderLineItem[];
  shipments?: OrderShipment[];
  returns?: ReturnRequest[];
  refunds?: OrderRefund[];
  timeline: OrderTimelineEntry[];
  metadata?: Record<string, any> | null;
  contentIpAcceptance?: LegalAcceptanceMarker | null;
  createdAt: string;
  updatedAt: string;
  testOrder?: boolean;
  deliveredAt?: string | null;
};

let container: Container | null = null;

async function ordersContainer(): Promise<Container> {
  if (!container) {
    const { orders } = await getContainers();
    container = orders;
  }
  return container;
}

function nowIso() {
  return new Date().toISOString();
}

export async function listOrders(
  accountId: string,
  options?: { limit?: number; cursor?: string | null }
): Promise<{ items: OrderDoc[]; continuation?: string | null }> {
  const c = await ordersContainer();
  const limitRequested = Number.isFinite(options?.limit) ? Math.floor(Number(options?.limit)) : null;
  const limit = limitRequested && limitRequested > 0 ? Math.min(limitRequested, 100) : 12;

  const query = {
    query: 'SELECT * FROM c WHERE c.accountId = @accountId ORDER BY c.createdAt DESC',
    parameters: [{ name: '@accountId', value: accountId }],
  };

  const optionsQuery: any = {
    partitionKey: accountId,
    maxItemCount: limit,
  };
  if (options?.cursor) {
    optionsQuery.continuationToken = options.cursor;
  }

  const iterator = c.items.query<OrderDoc>(query, optionsQuery);
  const { resources = [], continuationToken } = await iterator.fetchNext();
  return { items: resources, continuation: continuationToken ?? null };
}

export async function createOrder(doc: OrderDoc): Promise<OrderDoc> {
  const c = await ordersContainer();
  const now = nowIso();
  const record: OrderDoc = {
    ...doc,
    shippingAddress: {
      ...doc.shippingAddress,
      saved: doc.shippingAddress.saved ?? false,
    },
    createdAt: doc.createdAt ?? now,
    updatedAt: now,
    timeline: doc.timeline?.length ? doc.timeline : [{ at: now, state: doc.status, source: 'system' }],
    refunds: doc.refunds ?? [],
  };
  await c.items.create(record as any, { disableAutomaticIdGeneration: true });
  return record;
}

export async function replaceOrder(doc: OrderDoc): Promise<OrderDoc> {
  const c = await ordersContainer();
  doc.shippingAddress = {
    ...doc.shippingAddress,
    saved: doc.shippingAddress.saved ?? false,
  };
  doc.updatedAt = nowIso();
  await c.item(doc.id, doc.accountId).replace(doc as any);
  return doc;
}

export async function getOrder(accountId: string, orderId: string): Promise<OrderDoc | null> {
  const c = await ordersContainer();
  try {
    const { resource } = await c.item(orderId, accountId).read<OrderDoc>();
    return resource ?? null;
  } catch (err: any) {
    if (err?.code === 404) return null;
    throw err;
  }
}

export async function patchOrder(accountId: string, orderId: string, updates: Partial<OrderDoc>): Promise<OrderDoc> {
  const existing = await getOrder(accountId, orderId);
  if (!existing) {
    throw new Error('order_not_found');
  }
  const merged = { ...existing, ...updates, updatedAt: nowIso() } as OrderDoc;
  return replaceOrder(merged);
}

export async function appendTimeline(accountId: string, orderId: string, entry: OrderTimelineEntry) {
  const order = await getOrder(accountId, orderId);
  if (!order) {
    throw new Error('order_not_found');
  }
  order.timeline = [...(order.timeline ?? []), entry];
  order.status = (entry.state as OrderStatus) || order.status;
  await replaceOrder(order);
  return order;
}

export async function updateShipments(accountId: string, orderId: string, shipments: OrderShipment[]) {
  const order = await getOrder(accountId, orderId);
  if (!order) throw new Error('order_not_found');
  order.shipments = shipments;
  order.updatedAt = nowIso();
  await replaceOrder(order);
  return order;
}

export async function deleteOrder(accountId: string, orderId: string) {
  const c = await ordersContainer();
  try {
    await c.item(orderId, accountId).delete();
  } catch (err: any) {
    if (err?.code !== 404) {
      throw err;
    }
  }
}

export async function initiateReturn(
  accountId: string,
  orderId: string,
  payload: {
    reason: string;
    note?: string;
    items: Array<{ lineItemId: string; quantity: number; note?: string }>;
    attachments?: Array<{ blobName: string; url: string }>;
    label?: ReturnRequest['label'];
    returnId?: string;
  }
): Promise<{ order: OrderDoc; entry: ReturnRequest }> {
  const order = await getOrder(accountId, orderId);
  if (!order) throw new Error('order_not_found');

  const now = nowIso();
  const existingReturns = order.returns ?? [];
  const normalizedItems = checkReturnEligibility(order, payload);
  const reason = payload.reason.trim();
  const attachments = Array.isArray(payload.attachments) ? payload.attachments.filter(Boolean) : [];

  const id = payload.returnId || `ret_${Math.random().toString(36).slice(2, 10)}`;
  const entry: ReturnRequest = {
    id,
    reason,
    note: payload.note,
    attachments,
    items: normalizedItems,
    status: payload.label ? 'label_created' : 'requested',
    createdAt: now,
    updatedAt: now,
    label: payload.label,
  };

  order.returns = [...existingReturns, entry];
  order.updatedAt = now;
  order.timeline = [
    ...(order.timeline ?? []),
    { at: now, state: order.status, note: `Return requested (${reason})`, source: 'user' },
  ];
  const saved = await replaceOrder(order);
  return { order: decorateOrderForResponse(saved), entry };
}

export async function findOrderByPaymentIntent(paymentIntentId: string): Promise<OrderDoc | null> {
  const c = await ordersContainer();
  const query = {
    query: 'SELECT TOP 1 * FROM c WHERE c.paymentIntentId = @pi',
    parameters: [{ name: '@pi', value: paymentIntentId }],
  };
  const { resources } = await c.items
    .query<OrderDoc>(query, { enableCrossPartition: true } as any)
    .fetchAll();
  return resources?.[0] ?? null;
}

export async function findOrderByPrintfulId(printfulId: number | string): Promise<OrderDoc | null> {
  const c = await ordersContainer();
  const query = {
    query: 'SELECT TOP 1 * FROM c WHERE c.printful.id = @id OR c.printful.externalId = @ext',
    parameters: [
      { name: '@id', value: typeof printfulId === 'number' ? printfulId : Number(printfulId) },
      { name: '@ext', value: String(printfulId) },
    ],
  };
  const { resources } = await c.items
    .query<OrderDoc>(query, { enableCrossPartition: true } as any)
    .fetchAll();
  return resources?.[0] ?? null;
}

export async function updateOrderStatus(accountId: string, orderId: string, status: OrderStatus, note?: string, source: OrderTimelineEntry['source'] = 'system') {
  const now = nowIso();
  const order = await getOrder(accountId, orderId);
  if (!order) throw new Error('order_not_found');
  order.status = status;
  order.updatedAt = now;
  order.timeline = [...(order.timeline ?? []), { at: now, state: status, note, source }];
  await replaceOrder(order);
  return order;
}

export async function setOrderShippingSaved(accountId: string, orderId: string, saved: boolean): Promise<OrderDoc> {
  const order = await getOrder(accountId, orderId);
  if (!order) throw new Error('order_not_found');
  order.shippingAddress.saved = !!saved;
  return replaceOrder(order);
}

export async function upsertShipments(accountId: string, orderId: string, shipments: OrderShipment[] | undefined, status?: OrderStatus) {
  const order = await getOrder(accountId, orderId);
  if (!order) throw new Error('order_not_found');

  if (shipments) order.shipments = shipments;
  if (status) order.status = status;
  order.updatedAt = nowIso();
  await replaceOrder(order);
  return order;
}

function sortShipments(shipments: OrderShipment[] | undefined): OrderShipment[] {
  if (!Array.isArray(shipments)) return [];
  return [...shipments].sort((a, b) => {
    const aTime = a?.shippedAt ? new Date(a.shippedAt).getTime() : 0;
    const bTime = b?.shippedAt ? new Date(b.shippedAt).getTime() : 0;
    if (aTime && bTime && aTime !== bTime) {
      return bTime - aTime;
    }
    return (b?.id ?? 0) - (a?.id ?? 0);
  });
}

export type OrderResponse = OrderDoc & {
  latestShipment?: OrderShipment | null;
  estimatedDelivery?: string | null;
  deliveredAt?: string | null;
  returnEligible?: boolean;
  returnWindowClosesAt?: string | null;
};

export function decorateOrderForResponse(order: OrderDoc): OrderResponse {
  const shipments = sortShipments(order.shipments);
  const latestShipment = shipments[0] ?? null;
  const estimated =
    (typeof order.metadata?.estimatedDelivery === 'string' && order.metadata.estimatedDelivery) ||
    latestShipment?.estimatedDelivery ||
    null;

  const deliveredAt = determineDeliveredAt(order, shipments);
  const returnWindow = resolveReturnWindow(deliveredAt, shipments);
  const returnWindowClosesAt = returnWindow.windowEnd;
  const returnEligible = isReturnEligible(order, returnWindow.windowStart, returnWindow.windowEnd);

  return {
    ...order,
    latestShipment: latestShipment ?? null,
    estimatedDelivery: estimated,
    deliveredAt: deliveredAt ?? null,
    returnEligible,
    returnWindowClosesAt,
  };
}

function determineDeliveredAt(order: OrderDoc, shipments: OrderShipment[]): string | null {
  if (order.deliveredAt) return order.deliveredAt;
  for (const shipment of shipments) {
    if (shipment.deliveredAt) return shipment.deliveredAt;
    if (shipment.shippo?.status === 'DELIVERED' && shipment.shippo.statusDate) {
      return shipment.shippo.statusDate;
    }
  }
  return null;
}

function resolveReturnWindow(
  deliveredAt: string | null,
  shipments: OrderShipment[]
): { windowStart: string | null; windowEnd: string | null } {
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
  for (const shipment of shipments) {
    const shippedAt = shipment?.shippedAt;
    if (!shippedAt) continue;
    const shippedMs = new Date(shippedAt).getTime();
    if (Number.isFinite(shippedMs) && shippedMs > latestShippedMs) {
      latestShippedMs = shippedMs;
    }
  }

  if (!latestShippedMs) {
    return { windowStart: null, windowEnd: null };
  }

  return {
    windowStart: new Date(latestShippedMs + 5 * 24 * 60 * 60 * 1000).toISOString(),
    windowEnd: new Date(latestShippedMs + 35 * 24 * 60 * 60 * 1000).toISOString(),
  };
}

function isReturnEligible(order: OrderDoc, windowStart: string | null, windowEnd: string | null): boolean {
  if (!windowStart || !windowEnd) return false;
  const startMs = new Date(windowStart).getTime();
  const endMs = new Date(windowEnd).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
  const now = Date.now();
  if (now < startMs || now > endMs) return false;

  const remaining = computeReturnableQuantities(order);
  for (const qty of remaining.values()) {
    if (qty > 0) return true;
  }
  return false;
}

function computeReturnableQuantities(order: OrderDoc): Map<string, number> {
  const remaining = new Map<string, number>();
  for (const item of order.lineItems) {
    remaining.set(item.id, item.qty);
  }
  for (const ret of order.returns ?? []) {
    if (ret.status === 'canceled') continue;
    for (const line of ret.items ?? []) {
      const current = remaining.get(line.lineItemId);
      if (current !== undefined) {
        remaining.set(line.lineItemId, Math.max(0, current - line.quantity));
      }
    }
  }
  return remaining;
}

export function normalizePrintfulShipment(raw: any): OrderShipment {
  if (!raw || typeof raw !== 'object') {
    return {};
  }

  const rawTrackingNumber = raw.tracking_number ?? raw.trackingNumber;
  const rawTrackingUrl = raw.tracking_url ?? raw.trackingUrl;

  const shippedAt = (() => {
    const value = raw.shipped_at ?? raw.shippedAt ?? raw.created ?? raw.ship_date;
    if (!value) return undefined;
    if (typeof value === 'number') {
      return new Date(value * 1000).toISOString();
    }
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
    return undefined;
  })();

  const estimatedDelivery = (() => {
    const value = raw.estimated_delivery ?? raw.estimatedDelivery ?? raw.eta;
    if (!value) return undefined;
    if (typeof value === 'number') {
      return new Date(value * 1000).toISOString();
    }
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
    if (typeof value === 'string') {
      return value;
    }
    return undefined;
  })();

  const items = Array.isArray(raw.items)
    ? raw.items
        .map((item: any) => {
          const itemId = item?.item_id ?? item?.itemId ?? item?.id;
          const quantity = item?.quantity ?? item?.qty;
          if (itemId === undefined || quantity === undefined) return null;
          return { itemId: Number(itemId), quantity: Number(quantity) };
        })
        .filter(Boolean) as Array<{ itemId: number; quantity: number }>
    : undefined;

  return {
    id: typeof raw.id === 'number' ? raw.id : undefined,
    carrier: typeof raw.carrier === 'string' ? raw.carrier : undefined,
    service: typeof raw.service === 'string' ? raw.service : undefined,
    status: typeof raw.status === 'string' ? raw.status : undefined,
    trackingNumber: typeof rawTrackingNumber === 'string' ? rawTrackingNumber : undefined,
    trackingUrl: typeof rawTrackingUrl === 'string' ? rawTrackingUrl : undefined,
    shippedAt,
    estimatedDelivery,
    items,
  };
}

export function mergeShipments(existing: OrderShipment[] | undefined, updates: OrderShipment[]): OrderShipment[] {
  const base = Array.isArray(existing) ? [...existing] : [];
  const result = [...base];
  for (const update of updates) {
    if (!update) continue;
    const matchIndex = result.findIndex((shipment) => {
      if (shipment?.id && update.id && shipment.id === update.id) return true;
      if (shipment?.trackingNumber && update.trackingNumber && shipment.trackingNumber === update.trackingNumber) return true;
      return false;
    });
    if (matchIndex >= 0) {
      result[matchIndex] = {
        ...result[matchIndex],
        ...update,
        items: update.items ?? result[matchIndex].items,
        shippo: update.shippo ?? result[matchIndex].shippo,
      };
    } else {
      result.push(update);
    }
  }
  return sortShipments(result);
}

const ACTIVE_PRINTFUL_STATUSES = ['created', 'payment_pending', 'paid', 'submitted', 'in_fulfillment', 'on_hold', 'shipped'];

export async function listOrdersNeedingPrintfulSync(limit = 20, staleMinutes = 15): Promise<OrderDoc[]> {
  const c = await ordersContainer();
  const cutoff = new Date(Date.now() - Math.max(1, staleMinutes) * 60_000).toISOString();
  const query = {
    query: `
      SELECT TOP @limit *
      FROM c
      WHERE c.printful.id != null
        AND ARRAY_CONTAINS(@statuses, c.status)
        AND (
          NOT IS_DEFINED(c.printfulSyncedAt)
          OR c.printfulSyncedAt = null
          OR c.printfulSyncedAt < @cutoff
        )
    `,
    parameters: [
      { name: '@limit', value: Math.max(1, Math.min(limit, 100)) },
      { name: '@cutoff', value: cutoff },
      { name: '@statuses', value: ACTIVE_PRINTFUL_STATUSES },
    ],
  };

  const iterator = c.items.query<OrderDoc>(query, { enableCrossPartition: true, maxItemCount: limit } as any);
  const { resources } = await iterator.fetchAll();
  return resources ?? [];
}
