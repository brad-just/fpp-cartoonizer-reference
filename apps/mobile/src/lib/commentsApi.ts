import { resolveApiBase } from './api.base';
import { buildAuthHeaders } from './session';

export type CommentImage = {
  blobName?: string;
  container?: string;
  caption?: string;
  viewUrl?: string;
};

export type ProductComment = {
  id: string;
  name: string;
  rating: number;
  productId: string;
  variantId?: string;
  comment: string;
  images?: CommentImage[];
  spotlight?: boolean;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type CommentListResponse = {
  items: ProductComment[];
  nextCursor?: string | null;
};

const API_BASE = resolveApiBase().replace(/\/+$/, '');

function buildQuery(params: Record<string, string | number | null | undefined>) {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue;
    const trimmed = typeof value === 'string' ? value.trim() : value;
    if (trimmed === '' || trimmed === 'undefined' || trimmed === 'null') continue;
    usp.set(key, String(trimmed));
  }
  const qs = usp.toString();
  return qs ? `?${qs}` : '';
}

async function readJson(res: Response) {
  const data = await res.json().catch(() => null);
  return data ?? {};
}

export async function listProductComments(
  productId: string,
  options?: { variantId?: string; limit?: number; cursor?: string | null }
): Promise<CommentListResponse> {
  const query = buildQuery({
    productId,
    variantId: options?.variantId,
    limit: options?.limit,
    cursor: options?.cursor || undefined,
  });
  const res = await fetch(`${API_BASE}/comments${query}`, {
    method: 'GET',
    headers: await buildAuthHeaders(),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `Unable to load comments (${res.status}).`);
  }
  const payload = await readJson(res);
  return {
    items: Array.isArray(payload?.items) ? payload.items : [],
    nextCursor: payload?.nextCursor ?? null,
  };
}

export async function listSpotlightComments(
  options?: { limit?: number; cursor?: string | null }
): Promise<CommentListResponse> {
  const query = buildQuery({
    limit: options?.limit,
    cursor: options?.cursor || undefined,
  });
  const res = await fetch(`${API_BASE}/comments/spotlights${query}`, { method: 'GET' });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `Unable to load spotlights (${res.status}).`);
  }
  const payload = await readJson(res);
  return {
    items: Array.isArray(payload?.items) ? payload.items : [],
    nextCursor: payload?.nextCursor ?? null,
  };
}

export async function listAllComments(
  options?: { limit?: number; cursor?: string | null }
): Promise<CommentListResponse> {
  const query = buildQuery({
    limit: options?.limit,
    cursor: options?.cursor || undefined,
  });
  const res = await fetch(`${API_BASE}/comments/all${query}`, { method: 'GET' });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `Unable to load comments (${res.status}).`);
  }
  const payload = await readJson(res);
  return {
    items: Array.isArray(payload?.items) ? payload.items : [],
    nextCursor: payload?.nextCursor ?? null,
  };
}
