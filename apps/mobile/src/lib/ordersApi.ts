import { resolveApiBase } from './api.base';
import { buildAuthHeaders } from './session';
import type { CartDoc } from './shopApi';
import type { LegalAcceptanceMarker } from './legalHelpers';

async function headersBase() {
  return {
    'content-type': 'application/json',
    ...(await buildAuthHeaders()),
  };
}

function apiUrl(path: string): string {
  const base = resolveApiBase();
  if (!base) throw new Error('Missing apiBase (expo.extra.apiBase)');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

export type ShippingPayload = {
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

export type SubmitOrderPayload = {
  paymentIntentId: string;
  shipping?: ShippingPayload;
  orderId?: string;
  contentIpAcceptance?: LegalAcceptanceMarker | null;
};

export async function submitOrder(payload: SubmitOrderPayload): Promise<any> {
  const res = await fetch(apiUrl('/orders'), {
    method: 'POST',
    headers: await headersBase(),
    body: JSON.stringify({
      ...payload,
      shipping: payload.shipping
        ? {
            ...payload.shipping,
            saved: payload.shipping.saved ?? false,
          }
        : undefined,
      contentIpAcceptance: payload.contentIpAcceptance ?? undefined,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `order ${res.status}`);
  }
  return res.json();
}

export async function createDraftOrder(payload: {
  shipping: ShippingPayload;
  packingSlip?: { email?: string; phone?: string; message?: string; logoUrl?: string };
  metadata?: Record<string, any>;
  contentIpAcceptance?: LegalAcceptanceMarker | null;
}): Promise<{ order: any; cart: CartDoc }> {
  const res = await fetch(apiUrl('/checkout/draft'), {
    method: 'POST',
    headers: await headersBase(),
    body: JSON.stringify({
      ...payload,
      shipping: {
        ...payload.shipping,
        saved: payload.shipping.saved ?? false,
      },
      contentIpAcceptance: payload.contentIpAcceptance ?? undefined,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `draft ${res.status}`);
  }
  return res.json();
}

export async function cancelDraftOrder(payload?: { orderId?: string }): Promise<{ cancelledOrderId: string; cart: CartDoc }> {
  const res = await fetch(apiUrl('/checkout/draft/cancel'), {
    method: 'POST',
    headers: await headersBase(),
    body: JSON.stringify(payload ?? {}),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `draft_cancel ${res.status}`);
  }
  return res.json();
}

export async function getOrder(orderId: string): Promise<any> {
  const res = await fetch(apiUrl(`/orders/${encodeURIComponent(orderId)}`), {
    method: 'GET',
    headers: await headersBase(),
  });
  if (!res.ok) {
    throw new Error(`order ${res.status}`);
  }
  return res.json();
}

export async function listOrders(params?: { limit?: number; cursor?: string | null }): Promise<{ items: any[]; nextCursor: string | null }> {
  const search = new URLSearchParams();
  if (params?.limit) {
    search.set('limit', String(params.limit));
  }
  if (params?.cursor) {
    search.set('cursor', params.cursor);
  }
  const qs = search.toString();
  const res = await fetch(apiUrl(`/orders${qs ? `?${qs}` : ''}`), {
    method: 'GET',
    headers: await headersBase(),
    cache: 'no-store' as any,
  });
  if (!res.ok) {
    throw new Error(`orders ${res.status}`);
  }
  const data = await res.json().catch(() => ({ items: [] }));
  if (Array.isArray(data)) {
    return { items: data, nextCursor: null };
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  const nextCursor = typeof data?.nextCursor === 'string' ? data.nextCursor : null;
  return { items, nextCursor };
}

export async function cancelOrder(orderId: string): Promise<any> {
  const res = await fetch(apiUrl(`/orders/${encodeURIComponent(orderId)}/cancel`), {
    method: 'POST',
    headers: await headersBase(),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `order_cancel ${res.status}`);
  }
  return res.json();
}

export async function initiateReturn(orderId: string, payload: {
  reason: string;
  note?: string;
  items: Array<{ lineItemId: string; quantity: number; note?: string }>;
  attachments?: Array<{ blobName: string; url: string }>;
}): Promise<any> {
  const res = await fetch(apiUrl(`/orders/${encodeURIComponent(orderId)}/returns`), {
    method: 'POST',
    headers: await headersBase(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `order_return ${res.status}`);
  }
  return res.json();
}

export async function updateOrderShippingSaved(orderId: string, saved: boolean): Promise<any> {
  const url = apiUrl(`/orders/${encodeURIComponent(orderId)}/shipping-saved`);
  const method = saved ? 'POST' : 'DELETE';
  const init: RequestInit = {
    method,
    headers: await headersBase(),
  };
  if (saved) {
    init.body = JSON.stringify({ saved: true });
  }
  const res = await fetch(url, init);
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `orders_shipping_saved ${res.status}`);
  }
  return res.json();
}

export async function getReturnUploadSas(
  blobName: string,
  contentType: string
): Promise<{ uploadUrl: string; blobUrl: string; blobName: string }> {
  const res = await fetch(apiUrl(`/returns/uploads/sas`), {
    method: 'POST',
    headers: await headersBase(),
    body: JSON.stringify({ blobName, contentType }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `return_upload_sas ${res.status}`);
  }
  return res.json();
}
