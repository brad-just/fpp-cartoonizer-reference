import type { Container } from '@azure/cosmos';

import { getContainers } from '@petapp/common';

export type ArticleDoc = {
  id: string;
  slug: string;
  title: string;
  excerpt?: string;
  blocks?: ArticleBlock[];
  coverImage?: string;
  tags?: string[];
  status?: 'draft' | 'published' | 'archived' | string;
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
};

export type ArticleBlock =
  | { type: 'heading'; text: string; level?: 1 | 2 | 3 }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; url: string; caption?: string; alt?: string };

export type ArticleListResult = {
  items: ArticleDoc[];
  continuationToken?: string | null;
};

let cached: Container | null = null;

async function articlesContainer(): Promise<Container> {
  if (!cached) {
    const { articles } = await getContainers();
    cached = articles;
  }
  return cached;
}

// In-memory cache for published articles (5 minute TTL)
const CACHE_TTL_MS = 5 * 60 * 1000;

type ArticlesCache = {
  items: ArticleDoc[];
  fetchedAt: number;
};

let articlesCache: ArticlesCache | null = null;

export function invalidateArticlesCache() {
  articlesCache = null;
}

function normalizeLimit(limit?: number, fallback = 12) {
  const value = Number(limit);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(100, value));
}

async function fetchAllPublishedArticles(): Promise<ArticleDoc[]> {
  const container = await articlesContainer();
  const iterator = container.items.query<ArticleDoc>(
    {
      query:
        'SELECT c.id, c.slug, c.title, c.excerpt, c.coverImage, c.tags, c.status, c.publishedAt, c.createdAt, c.updatedAt, c._ts FROM c WHERE c.status = @status ORDER BY c._ts DESC',
      parameters: [{ name: '@status', value: 'published' }],
    }
  );
  const allItems: ArticleDoc[] = [];
  while (iterator.hasMoreResults()) {
    const { resources = [] } = await iterator.fetchNext();
    allItems.push(...resources);
  }
  return allItems;
}

export async function listPublishedArticles(
  limit?: number,
  continuationToken?: string | null
): Promise<ArticleListResult> {
  const now = Date.now();
  const requestedLimit = normalizeLimit(limit, 12);

  // Use cache for first page requests (no continuation token)
  if (!continuationToken) {
    if (articlesCache && now - articlesCache.fetchedAt < CACHE_TTL_MS) {
      // Return from cache
      const items = articlesCache.items.slice(0, requestedLimit);
      const hasMore = articlesCache.items.length > requestedLimit;
      return {
        items,
        continuationToken: hasMore ? `offset:${requestedLimit}` : null,
      };
    }

    // Fetch all published articles and cache them
    const allItems = await fetchAllPublishedArticles();
    articlesCache = { items: allItems, fetchedAt: now };

    const items = allItems.slice(0, requestedLimit);
    const hasMore = allItems.length > requestedLimit;
    return {
      items,
      continuationToken: hasMore ? `offset:${requestedLimit}` : null,
    };
  }

  // Handle pagination from cache using offset
  if (continuationToken.startsWith('offset:') && articlesCache && now - articlesCache.fetchedAt < CACHE_TTL_MS) {
    const offset = parseInt(continuationToken.slice(7), 10) || 0;
    const items = articlesCache.items.slice(offset, offset + requestedLimit);
    const hasMore = articlesCache.items.length > offset + requestedLimit;
    return {
      items,
      continuationToken: hasMore ? `offset:${offset + requestedLimit}` : null,
    };
  }

  // Fallback to direct DB query for legacy continuation tokens
  const container = await articlesContainer();
  const iterator = container.items.query<ArticleDoc>(
    {
      query:
        'SELECT c.id, c.slug, c.title, c.excerpt, c.coverImage, c.tags, c.status, c.publishedAt, c.createdAt, c.updatedAt, c._ts FROM c WHERE c.status = @status ORDER BY c._ts DESC',
      parameters: [{ name: '@status', value: 'published' }],
    },
    {
      maxItemCount: requestedLimit,
      continuationToken: continuationToken || undefined,
    }
  );
  const { resources = [], continuationToken: nextToken } = await iterator.fetchNext();
  return { items: resources, continuationToken: nextToken ?? null };
}

export async function getPublishedArticleBySlug(slug: string): Promise<ArticleDoc | null> {
  if (!slug?.trim()) return null;
  const container = await articlesContainer();
  const iterator = container.items.query<ArticleDoc>(
    {
      query: 'SELECT * FROM c WHERE (c.slug = @slug OR c.id = @slug) AND c.status = @status',
      parameters: [
        { name: '@slug', value: slug.trim() },
        { name: '@status', value: 'published' },
      ],
    },
    {
      maxItemCount: 1,
    }
  );
  const { resources = [] } = await iterator.fetchNext();
  return resources[0] ?? null;
}
