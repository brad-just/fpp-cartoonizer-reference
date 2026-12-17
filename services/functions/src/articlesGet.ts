import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import type { ArticleDoc, ArticleBlock } from './db/articles';
import { getPublishedArticleBySlug, listPublishedArticles } from './db/articles';
import { decodeCursor, encodeCursor } from './util/cursor';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
  'Cache-Control': 'public, max-age=300',
};

const DEFAULT_IMAGE_CONTAINER = process.env.ARTICLES_IMAGES_CONTAINER || process.env.ARTICLE_IMAGES_CONTAINER || 'article-images';

function apiBaseFrom(req: HttpRequest) {
  const u = new URL(req.url);
  const hasApi = u.pathname.split('/').includes('api');
  return `${u.protocol}//${u.host}${hasApi ? '/api' : ''}`;
}

const clean = (v?: string | null) => {
  if (!v) return undefined;
  const t = String(v).trim();
  const bad = t.toLowerCase();
  return bad === 'undefined' || bad === 'null' ? undefined : t;
};

function clampLimit(value: number) {
  if (!Number.isFinite(value)) return 12;
  return Math.max(1, Math.min(100, value));
}

function normalizeTags(tags?: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((tag) => (typeof tag === 'string' ? tag.trim() : ''))
    .filter(Boolean);
}

function resolveImageUrl(input: unknown, apiBase: string): string | undefined {
  if (typeof input !== 'string') return undefined;
  const trimmed = clean(input);
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.hostname.toLowerCase().endsWith('.blob.core.windows.net')) {
        const parts = url.pathname.replace(/^\/+/, '').split('/').filter(Boolean);
        const container = parts.shift() || '';
        const blobName = parts.join('/');
        if (
          container &&
          blobName &&
          container.toLowerCase() === DEFAULT_IMAGE_CONTAINER.toLowerCase()
        ) {
          return `${apiBase}/images?blob=${encodeURIComponent(blobName)}&container=${encodeURIComponent(container)}`;
        }
      }
    } catch {
      return trimmed;
    }
    return trimmed;
  }
  const blobName = trimmed.replace(/^\/+/, '');
  if (!blobName) return undefined;
  return `${apiBase}/images?blob=${encodeURIComponent(blobName)}&container=${encodeURIComponent(DEFAULT_IMAGE_CONTAINER)}`;
}

function normalizeBlocks(raw: unknown, apiBase: string): ArticleBlock[] {
  if (!Array.isArray(raw)) return [];
  const blocks: ArticleBlock[] = [];
  for (const block of raw) {
    if (!block || typeof block !== 'object') continue;
    const data = block as Record<string, any>;
    const type = typeof data.type === 'string' ? data.type.toLowerCase() : '';
    if (type === 'heading' && typeof data.text === 'string') {
      const levelRaw = Number(data.level);
      const level = Number.isFinite(levelRaw) ? Math.max(1, Math.min(3, levelRaw)) : 2;
      blocks.push({ type: 'heading', text: data.text.trim(), level: level as 1 | 2 | 3 });
      continue;
    }
    if (type === 'list' && Array.isArray(data.items)) {
      const items = data.items.map((item: unknown) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
      if (items.length) blocks.push({ type: 'list', items });
      continue;
    }
    if (type === 'image') {
      const url = resolveImageUrl(data.url ?? data.src, apiBase);
      if (!url) continue;
      blocks.push({
        type: 'image',
        url,
        caption: clean(data.caption),
        alt: clean(data.alt),
      });
      continue;
    }
    const text = typeof data.text === 'string' ? data.text.trim() : '';
    if (text) {
      blocks.push({ type: 'paragraph', text });
    }
  }
  return blocks;
}

function mapArticleSummary(doc: ArticleDoc, apiBase: string) {
  const ts = (doc as any)?._ts;
  const publishedAt = clean(doc.publishedAt) || (typeof ts === 'number' ? new Date(ts * 1000).toISOString() : undefined);
  const coverImage = resolveImageUrl(doc.coverImage, apiBase);
  return {
    id: String(doc.id),
    slug: clean(doc.slug) || String(doc.id),
    title: clean(doc.title) || 'Untitled',
    excerpt: clean(doc.excerpt),
    coverImage,
    tags: normalizeTags(doc.tags),
    status: clean(doc.status),
    publishedAt,
    createdAt: clean(doc.createdAt),
    updatedAt: clean(doc.updatedAt),
  };
}

function mapArticleDetail(doc: ArticleDoc, apiBase: string) {
  return {
    ...mapArticleSummary(doc, apiBase),
    blocks: normalizeBlocks((doc as any).blocks, apiBase),
  };
}

app.http('articles-get', {
  route: 'articles',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: CORS };

    try {
      const url = new URL(req.url);
      const slug = clean(url.searchParams.get('slug'));
      const limitQ = Number(url.searchParams.get('limit') || 12);
      const limit = clampLimit(limitQ);
      const cursorParam = url.searchParams.get('cursor');
      const cursorDecoded = cursorParam ? decodeCursor<{ token?: string }>(cursorParam) : null;
      const continuationToken = cursorDecoded?.token || null;
      const apiBase = apiBaseFrom(req);

      if (slug) {
        const doc = await getPublishedArticleBySlug(slug);
        if (!doc) {
          return { status: 404, jsonBody: { error: 'not_found' }, headers: CORS };
        }
        return { status: 200, jsonBody: { item: mapArticleDetail(doc, apiBase) }, headers: CORS };
      }

      const { items, continuationToken: nextToken } = await listPublishedArticles(limit, continuationToken);
      return {
        status: 200,
        jsonBody: {
          items: items.map((doc) => mapArticleSummary(doc, apiBase)),
          nextCursor: nextToken ? encodeCursor({ token: nextToken }) : null,
        },
        headers: CORS,
      };
    } catch (err: any) {
      ctx.error?.('[articlesGet] error', err?.message || err);
      return { status: 500, jsonBody: { error: 'server_error' }, headers: CORS };
    }
  },
});
