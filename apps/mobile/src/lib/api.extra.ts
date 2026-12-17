// apps/mobile/src/lib/api.extra.ts
import { resolveApiBase } from './api.base';
import { buildAuthHeaders, GuestTokens, clearUserAuthTokens } from './session';
import type { LegalAcceptanceMarker } from './legalHelpers';

export const API_BASE = resolveApiBase();

type RequestOptions = RequestInit & {
  guestAuth?: boolean;
};

export async function req(path: string, init: RequestOptions = {}, attempt = 0) {
  const headers = new Headers(init.headers || {});
  const useGuestAuth = init.guestAuth !== false;

  if (useGuestAuth && !headers.has('authorization')) {
    const authHeaders = await buildAuthHeaders();
    for (const [key, value] of Object.entries(authHeaders)) {
      headers.set(key, value);
    }
  }

  if (!(headers as any).get?.('content-type') && init.body) {
    headers.set('content-type', 'application/json');
  }

  const url = `${API_BASE}${path}`;
  const { guestAuth: _guestAuth, ...rest } = init;
  const hadUserBearer = headers.has('authorization') && headers.has('x-guest-authorization');
  const res = await fetch(url, { ...rest, headers });
  if (res.status === 401 && useGuestAuth && attempt === 0) {
    if (hadUserBearer) {
      await clearUserAuthTokens('unauthorized').catch(() => {});
    }
    await GuestTokens.clear();
    const retryInit: RequestOptions = { ...init };
    delete (retryInit as any).headers;
    return req(path, retryInit, attempt + 1);
  }

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} for ${url}: ${txt || res.statusText}`);
  }
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

export async function getUploadSas(contentType: string, sizeBytes: number) {
  return req(`/uploads/sas`, {
    method: 'POST',
    body: JSON.stringify({ contentType, sizeBytes }),
  }) as Promise<{
    putUrl: string; blobName: string; expiresAt: string; contentType: string;
  }>;
}

type CartoonizeOptions = {
  basePrompt?: string;
  userPrompt?: string;
  species?: string;
  contentIpAcceptance?: LegalAcceptanceMarker | null;
};

export async function createCartoonizeJob(
  petId: string, 
  sourceBlobName: string, 
  style?: string, 
  petName?: string,
  opts?: CartoonizeOptions // optional, non-breaking)
){
  const body: Record<string, any> = { sourceBlobName, style, petName };
  if (opts?.basePrompt) body.basePrompt = opts.basePrompt;
  if (opts?.userPrompt) body.userPrompt = opts.userPrompt;
  if (opts?.species) body.species = opts.species;
  if (opts?.contentIpAcceptance) body.contentIpAcceptance = opts.contentIpAcceptance;
  return req(`/pets/${encodeURIComponent(petId)}/assets/cartoonize`, {
    method: 'POST',
    body: JSON.stringify(body),
  }) as Promise<{ jobId: string; status: string }>;
}

export async function getJob(jobId: string) { return req(`/jobs/${jobId}`) as Promise<any>; }

export async function createShareLink(jobId: string) {
  const trimmed = (jobId || '').trim();
  if (!trimmed) throw new Error('jobId required');
  return req('/share', {
    method: 'POST',
    body: JSON.stringify({ jobId: trimmed }),
  }) as Promise<{ shareId: string }>;
}

export async function getGallery(params?: { petId?: string; cursor?: string | null; limit?: number }) {
  const q = new URLSearchParams();
  if (params?.cursor) q.set('cursor', params.cursor);
  if (params?.limit) q.set('limit', String(params.limit));
  const path = params?.petId ? `/gallery/${encodeURIComponent(params.petId)}` : '/gallery';
  const qs = q.toString();
  return req(`${path}${qs ? `?${qs}` : ''}`) as Promise<{ items: any[]; nextCursor?: string | null }>;
}

export async function deleteGalleryAssets(ids: string[]): Promise<void> {
  if (!ids?.length) throw new Error('ids[] required');
  await req('/assets/delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}
