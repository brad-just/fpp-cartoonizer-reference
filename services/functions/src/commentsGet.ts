import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import type { ProductCommentDoc, CommentImage } from './db/comments';
import { listCommentsByProduct } from './db/comments';
import { decodeCursor, encodeCursor } from './util/cursor';
import { requireIdentity } from './http/withAuth';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

const DEFAULT_IMAGE_CONTAINER = process.env.COMMENTS_IMAGES_CONTAINER || 'comment-images';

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

function clampRating(raw: any) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(5, num));
}

function normalizeImages(
  raw: unknown,
  apiBase: string
): Array<CommentImage & { viewUrl?: string }> {
  const list = Array.isArray(raw) ? raw : [];
  const out: Array<CommentImage & { viewUrl?: string }> = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const blobName = item.trim();
      if (!blobName) continue;
      const container = DEFAULT_IMAGE_CONTAINER;
      const viewUrl = `${apiBase}/images?blob=${encodeURIComponent(blobName)}&container=${encodeURIComponent(container)}`;
      out.push({ blobName, container, viewUrl });
      continue;
    }
    if (item && typeof item === 'object') {
      const data = item as Partial<CommentImage>;
      const blobName = clean(data.blobName) || '';
      if (!blobName) continue;
      const container = clean(data.container) || DEFAULT_IMAGE_CONTAINER;
      const viewUrl = `${apiBase}/images?blob=${encodeURIComponent(blobName)}&container=${encodeURIComponent(container)}`;
      out.push({
        blobName,
        container,
        caption: clean(data.caption),
        viewUrl,
      });
    }
  }
  return out;
}

function mapComment(doc: ProductCommentDoc, apiBase: string) {
  const ts = (doc as any)?._ts;
  const createdAt = clean(doc?.createdAt) || (typeof ts === 'number' ? new Date(ts * 1000).toISOString() : undefined);
  return {
    id: String(doc.id),
    name: clean(doc.name) || 'Anonymous',
    rating: clampRating(doc.rating),
    productId: String(doc.productId || ''),
    variantId: clean(doc.variantId),
    comment: clean((doc as any).comment) || clean((doc as any).commentText) || '',
    images: normalizeImages(doc.images, apiBase),
    spotlight: Boolean(doc.spotlight),
    status: clean(doc.status),
    createdAt,
    updatedAt: clean(doc.updatedAt),
  };
}

app.http('comments-get', {
  route: 'comments',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: CORS };
    const res = await requireIdentity(async (req, ctx) => {
      try {
        const url = new URL(req.url);
        const productId = clean(url.searchParams.get('productId')) || '';
        const variantId = clean(url.searchParams.get('variantId'));
        const limitQ = Number(url.searchParams.get('limit') || 24);
        const limit = Math.max(1, Math.min(100, Number.isFinite(limitQ) ? limitQ : 24));
        const cursorParam = url.searchParams.get('cursor');
        const cursorDecoded = cursorParam ? decodeCursor<{ token?: string }>(cursorParam) : null;
        const continuationToken = cursorDecoded?.token || null;

        if (!productId) {
          return { status: 400, jsonBody: { error: 'productId is required' } };
        }

        const { items, continuationToken: nextToken } = await listCommentsByProduct(
          productId,
          variantId,
          limit,
          continuationToken
        );
        const apiBase = apiBaseFrom(req);
        const mapped = items.map((doc) => mapComment(doc, apiBase));

        return {
          status: 200,
          jsonBody: {
            items: mapped,
            nextCursor: nextToken ? encodeCursor({ token: nextToken }) : null,
          },
        };
      } catch (err: any) {
        ctx.error?.('[commentsGet] error', err?.message || err);
        return { status: 500, jsonBody: { error: 'server_error' } };
      }
    })(req, ctx);
    return { ...res, headers: { ...CORS, ...(res.headers || {}) } };
  },
});
