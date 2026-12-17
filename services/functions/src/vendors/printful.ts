// services/functions/src/vendors/printful.ts
import { setTimeout as sleep } from 'node:timers/promises';

const RAW_BASE_URL = (process.env.PRINTFUL_API_BASE || 'https://api.printful.com').replace(/\/$/, '');
const BASE_URL_URL = new URL(RAW_BASE_URL);
if (BASE_URL_URL.hostname !== 'api.printful.com') {
  throw new Error(`PRINTFUL_API_BASE must point to https://api.printful.com. Received host: ${BASE_URL_URL.hostname}`);
}
const BASE_URL = BASE_URL_URL.origin;
const API_KEY = process.env.PRINTFUL_API_KEY;
const STORE_ID = process.env.PRINTFUL_STORE_ID;
const DEFAULT_TIMEOUT = Number(process.env.PRINTFUL_TIMEOUT_MS || 15000);

export class PrintfulError extends Error {
  public readonly status: number;
  public readonly code: number;
  public readonly responseBody: unknown;

  constructor(message: string, status: number, code: number, body: unknown) {
    super(message);
    this.name = 'PrintfulError';
    this.status = status;
    this.code = code;
    this.responseBody = body;
  }
}

export type PrintfulRequestInit = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
};

type PrintfulResponseEnvelope<T> = {
  code: number;
  result: T;
  error?: { reason?: string; message?: string };
};

async function request<T>(path: string, init: PrintfulRequestInit = {}): Promise<T> {
  if (!API_KEY) {
    throw new Error('PRINTFUL_API_KEY is not configured');
  }

  const method = init.method ?? (init.body ? 'POST' : 'GET');
  const url = new URL(path.startsWith('http') ? path : `${BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`);

  const query = init.query ?? {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    url.searchParams.set(key, String(value));
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${API_KEY}`,
  };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (STORE_ID) headers['X-PF-Store-Id'] = STORE_ID;

  const retries = Math.max(0, init.retries ?? 1);

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT;
    const { signal, cleanup } = createAbortController(timeoutMs, init.signal);

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal,
      });

      const contentType = response.headers.get('content-type') || '';
      const text = await response.text();

      let payload: PrintfulResponseEnvelope<T>;
      try {
        payload = text ? (JSON.parse(text) as PrintfulResponseEnvelope<T>) : { code: response.status, result: null as T };
      } catch (parseErr) {
        throw new PrintfulError(
          `Invalid JSON response from Printful (${response.status}). Body: ${text.slice(0, 200)}`,
          response.status,
          response.status,
          { body: text, contentType }
        );
      }

      if (!response.ok || (payload.code && payload.code >= 400)) {
        throw new PrintfulError(
          payload?.error?.message || response.statusText || 'Printful API error',
          response.status,
          payload.code ?? response.status,
          payload ?? text
        );
      }

      return payload.result;
    } catch (err) {
      lastErr = err;

      const cause = (err as any)?.cause;
      if (cause) {
        console.error('[printful] request failed', JSON.stringify({
          message: (err as Error)?.message,
          code: cause?.code,
          syscall: cause?.syscall,
          address: cause?.address,
          port: cause?.port,
        }));
      }

      if (attempt >= retries || (err as any)?.name === 'AbortError') {
        throw err;
      }

      // simple exponential backoff: 200ms * 2^attempt with jitter
      const backoffMs = 200 * Math.pow(2, attempt) + Math.random() * 150;
      await sleep(backoffMs);
    } finally {
      cleanup();
    }
  }

  throw lastErr;
}

function createAbortController(timeoutMs: number, external?: AbortSignal) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let externalListener: (() => void) | undefined;

  if (external) {
    if (external.aborted) {
      controller.abort();
    } else {
      externalListener = () => controller.abort();
      external.addEventListener('abort', externalListener, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      if (external && externalListener) {
        external.removeEventListener('abort', externalListener);
      }
    },
  };
}

// --- Orders -----------------------------------------------------------------

export interface PrintfulOrderFile {
  type?: string;
  placement?: string;
  url: string;
  filename?: string;
  position?: {
    area_width?: number;
    area_height?: number;
    width?: number;
    height?: number;
    top?: number;
    left?: number;
  };
}

export interface PrintfulItemOption {
  id: string;
  value: string | number | boolean;
}

export interface PrintfulOrderItem {
  variant_id: number;
  quantity: number;
  name?: string;
  retail_price?: string;
  files: PrintfulOrderFile[];
  options?: PrintfulItemOption[];
  external_id?: string;
}

export interface PrintfulRecipient {
  name: string;
  company?: string;
  address1: string;
  address2?: string;
  city: string;
  state_code?: string;
  state_name?: string;
  country_code: string;
  zip: string;
  phone?: string;
  email?: string;
}

export interface PrintfulOrderInput {
  external_id?: string;
  recipient: PrintfulRecipient;
  items: PrintfulOrderItem[];
  retail_costs?: {
    subtotal?: number;
    shipping?: number;
    tax?: number;
    discount?: number;
  };
  packing_slip?: {
    email?: string;
    phone?: string;
    message?: string;
    logo_url?: string;
  };
  shipping?: string;
  gift?: {
    subject?: string;
    message?: string;
  };
  metadata?: Record<string, string | number | boolean>;
}

export interface PrintfulCostSummary {
  currency: string;
  subtotal: number;
  discount?: number;
  shipping?: number;
  digitization?: number;
  additional_fee?: number;
  fulfillment_fee?: number;
  tax?: number;
  vat?: number;
  total?: number;
}

export interface PrintfulShipment {
  id: number;
  carrier?: string;
  service?: string;
  tracking_number?: string;
  tracking_url?: string;
  shipped_at?: number;
  status?: string;
  items?: Array<{ item_id: number; quantity: number }>;
}

export interface PrintfulOrder {
  id: number;
  external_id?: string;
  status: string;
  created: number;
  updated: number;
  recipient: PrintfulRecipient;
  items: PrintfulOrderItem[];
  costs?: PrintfulCostSummary;
  retail_costs?: PrintfulCostSummary;
  shipments?: PrintfulShipment[];
  packing_slip?: PrintfulOrderInput['packing_slip'];
  shipping?: string;
  shipping_service_name?: string;
}

export async function estimateOrderCosts(input: PrintfulOrderInput): Promise<PrintfulCostSummary> {
  const result = await request<{ costs: PrintfulCostSummary }>(`/orders/estimate-costs`, {
    method: 'POST',
    body: input,
  });
  return result.costs;
}

export async function createOrder(input: PrintfulOrderInput, options: { confirm?: boolean } = {}): Promise<PrintfulOrder> {
  const result = await request<PrintfulOrder>(`/orders`, {
    method: 'POST',
    query: { confirm: options.confirm ? 1 : 0 },
    body: input,
  });
  return result;
}

export async function getOrder(idOrExternal: string | number): Promise<PrintfulOrder> {
  return request<PrintfulOrder>(`/orders/${encodeURIComponent(String(idOrExternal))}`);
}

export async function updateOrder(idOrExternal: string | number, patch: Partial<PrintfulOrderInput>, options: { confirm?: boolean } = {}) {
  return request<PrintfulOrder>(`/orders/${encodeURIComponent(String(idOrExternal))}`, {
    method: 'PUT',
    query: { confirm: options.confirm ? 1 : 0 },
    body: patch,
  });
}

export async function confirmOrder(idOrExternal: string | number) {
  return request<PrintfulOrder>(`/orders/${encodeURIComponent(String(idOrExternal))}/confirm`, {
    method: 'POST',
  });
}

export async function cancelOrder(idOrExternal: string | number) {
  return request<PrintfulOrder>(`/orders/${encodeURIComponent(String(idOrExternal))}`, {
    method: 'DELETE',
  });
}

// --- Mockup generator (optional for storefront imagery) ---------------------

export interface MockupTaskResponse {
  task_key: string;
}

export interface MockupGenerationExtraMockup {
  title?: string;
  url?: string;
  option?: string;
  option_group?: string;
}

export interface MockupGenerationMockup {
  placement?: string;
  display_name?: string;
  variant_ids?: number[];
  extra?: MockupGenerationExtraMockup[];
}

export interface MockupGenerationPrintfile {
  variant_ids?: number[];
  placement?: string;
  url?: string;
}

export interface MockupGenerationResult {
  status: string;
  task_key?: string;
  error?: string;
  mockups?: MockupGenerationMockup[];
  printfiles?: MockupGenerationPrintfile[];
}

export async function createMockupTask(productId: number, payload: Record<string, unknown>) {
  return request<MockupTaskResponse>(`/mockup-generator/create-task/${productId}`, {
    method: 'POST',
    body: payload,
  });
}

export async function getMockupTask(taskKey: string): Promise<MockupGenerationResult> {
  return request<MockupGenerationResult>(`/mockup-generator/task`, {
    query: { task_key: taskKey },
  });
}

// --- Webhooks ----------------------------------------------------------------

export type PrintfulWebhookEvent<T = any> = {
  type: string;
  created: number;
  retries: number;
  store: number;
  data: T;
};
