import { resolveApiBase } from './api.base';
import { buildAuthHeaders } from './session';
import type { DescriptionBlock } from './shopApi';

export type LegalAcceptanceRecord = {
  version: string;
  acceptedAt: string;
  source?: string | null;
  captureScreenId?: string | null;
  scope?: 'account' | 'session';
};

export type LegalDocument = {
  id: 'terms-of-use' | 'content-ip' | string;
  title: string;
  version: string;
  updatedAt?: string;
  captureScreenId?: string;
  acknowledgementText?: string;
  previewBullets?: string[];
  descriptionBlocks?: DescriptionBlock[];
  acceptance?: {
    account?: LegalAcceptanceRecord | null;
    session?: LegalAcceptanceRecord | null;
  };
};

export type LegalDocumentsResponse = {
  documents: LegalDocument[];
};

async function authHeaders() {
  return {
    'content-type': 'application/json',
    ...(await buildAuthHeaders()),
  };
}

function legalUrl(path: string): string {
  const base = resolveApiBase();
  if (!base) throw new Error('Missing apiBase (expo.extra.apiBase)');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

function normalizeResponse(data: any): LegalDocumentsResponse {
  if (!data || typeof data !== 'object') return { documents: [] };
  const docs = Array.isArray(data.documents) ? data.documents : [];
  return {
    documents: docs.map((doc: any) => ({
      id: String(doc?.id || ''),
      title: String(doc?.title || ''),
      version: String(doc?.version || ''),
      updatedAt: typeof doc?.updatedAt === 'string' ? doc.updatedAt : undefined,
      captureScreenId: typeof doc?.captureScreenId === 'string' ? doc.captureScreenId : undefined,
      acknowledgementText:
        typeof doc?.acknowledgementText === 'string' ? doc.acknowledgementText : undefined,
      previewBullets: Array.isArray(doc?.previewBullets)
        ? doc.previewBullets.map((point: any) => String(point))
        : undefined,
      descriptionBlocks: Array.isArray(doc?.descriptionBlocks) ? doc.descriptionBlocks : undefined,
      acceptance: doc?.acceptance
        ? {
            account: doc.acceptance.account || null,
            session: doc.acceptance.session || null,
          }
        : undefined,
    })),
  };
}

export async function fetchLegalDocuments(): Promise<LegalDocumentsResponse> {
  const res = await fetch(legalUrl('/legal/content'), {
    method: 'GET',
    headers: await authHeaders(),
    cache: 'no-store' as any,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `legal_content ${res.status}`);
  }
  const data = await res.json().catch(() => ({}));
  return normalizeResponse(data);
}

export async function fetchPublicLegalDocuments(): Promise<LegalDocumentsResponse> {
  const res = await fetch(legalUrl('/legal/documents'), {
    method: 'GET',
    headers: { 'content-type': 'application/json' },
    cache: 'no-store' as any,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `legal_documents ${res.status}`);
  }
  const data = await res.json().catch(() => ({}));
  return normalizeResponse(data);
}

export async function acceptLegalDocuments(
  documents: Array<{ id: string; captureScreenId?: string }>
): Promise<LegalDocumentsResponse> {
  const payload = {
    documents,
    source: 'mobile-app',
  };
  const res = await fetch(legalUrl('/legal/accept'), {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `legal_accept ${res.status}`);
  }
  const data = await res.json().catch(() => ({}));
  return normalizeResponse(data);
}
