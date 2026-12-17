import { resolveApiBase } from './api.base';

export type ArticleSummary = {
  id: string;
  slug: string;
  title: string;
  excerpt?: string;
  coverImage?: string;
  tags?: string[];
  publishedAt?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type ArticleDetail = ArticleSummary & {
  blocks?: ArticleBlock[];
};

export type ArticleBlock =
  | { type: 'heading'; text: string; level?: 1 | 2 | 3 }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; url: string; caption?: string; alt?: string };

export type ArticleListResponse = {
  items: ArticleSummary[];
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

export async function listArticles(
  options?: { limit?: number; cursor?: string | null }
): Promise<ArticleListResponse> {
  const query = buildQuery({
    limit: options?.limit,
    cursor: options?.cursor || undefined,
  });
  const res = await fetch(`${API_BASE}/articles${query}`, { method: 'GET' });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `Unable to load articles (${res.status}).`);
  }
  const payload = await readJson(res);
  return {
    items: Array.isArray(payload?.items) ? payload.items : [],
    nextCursor: payload?.nextCursor ?? null,
  };
}

export async function getArticle(slug: string): Promise<ArticleDetail | null> {
  const clean = (slug || '').trim();
  if (!clean) {
    throw new Error('slug is required');
  }
  const query = buildQuery({ slug: clean });
  const res = await fetch(`${API_BASE}/articles${query}`, { method: 'GET' });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `Unable to load article (${res.status}).`);
  }
  const payload = await readJson(res);
  return payload?.item ?? null;
}
