import type { Container } from '@azure/cosmos';

import { getContainers } from '@petapp/common';

export type CommentImage = {
  blobName: string;
  container?: string;
  caption?: string;
};

export type ProductCommentDoc = {
  id: string;
  productId: string;
  variantId?: string;
  name: string;
  rating: number;
  comment: string;
  images?: CommentImage[];
  spotlight?: boolean;
  status?: 'pending' | 'approved' | 'rejected' | string;
  createdAt: string;
  updatedAt: string;
};

export type CommentListResult = {
  items: ProductCommentDoc[];
  continuationToken?: string | null;
};

let cached: Container | null = null;

async function commentsContainer(): Promise<Container> {
  if (!cached) {
    const { comments } = await getContainers();
    cached = comments;
  }
  return cached;
}

// In-memory cache for spotlight and approved comments (5 minute TTL)
const CACHE_TTL_MS = 5 * 60 * 1000;

type SpotlightCache = {
  items: ProductCommentDoc[];
  fetchedAt: number;
};

type ApprovedCommentsCache = {
  items: ProductCommentDoc[];
  fetchedAt: number;
};

let spotlightCache: SpotlightCache | null = null;
let approvedCommentsCache: ApprovedCommentsCache | null = null;

export function invalidateCommentsCache() {
  spotlightCache = null;
  approvedCommentsCache = null;
}

export function invalidateSpotlightCache() {
  spotlightCache = null;
}

export function invalidateApprovedCommentsCache() {
  approvedCommentsCache = null;
}

function normalizeLimit(limit?: number, fallback = 24) {
  const value = Number(limit);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(100, value));
}

export async function listCommentsByProduct(
  productId: string,
  variantId?: string | null,
  limit?: number,
  continuationToken?: string | null
): Promise<CommentListResult> {
  if (!productId?.trim()) {
    return { items: [], continuationToken: null };
  }
  const container = await commentsContainer();
  const cleanProductId = productId.trim();
  const cleanVariantId = variantId?.trim();
  const params: Array<{ name: string; value: string }> = [
    { name: '@productId', value: cleanProductId },
    { name: '@status', value: 'approved' },
  ];
  let queryText = 'SELECT * FROM c WHERE c.productId = @productId AND c.status = @status';
  if (cleanVariantId) {
    queryText += ' AND c.variantId = @variantId';
    params.push({ name: '@variantId', value: cleanVariantId });
  }
  queryText += ' ORDER BY c._ts DESC';

  const iterator = container.items.query<ProductCommentDoc>(
    { query: queryText, parameters: params },
    {
      maxItemCount: normalizeLimit(limit),
      continuationToken: continuationToken || undefined,
      partitionKey: cleanProductId,
    }
  );
  const { resources = [], continuationToken: nextToken } = await iterator.fetchNext();
  return { items: resources, continuationToken: nextToken ?? null };
}

async function fetchAllSpotlightComments(): Promise<ProductCommentDoc[]> {
  const container = await commentsContainer();
  const iterator = container.items.query<ProductCommentDoc>(
    {
      query: 'SELECT * FROM c WHERE c.spotlight = true AND c.status = @status ORDER BY c._ts DESC',
      parameters: [{ name: '@status', value: 'approved' }],
    },
    { enableCrossPartitionQuery: true } as any
  );
  const allItems: ProductCommentDoc[] = [];
  while (iterator.hasMoreResults()) {
    const { resources = [] } = await iterator.fetchNext();
    allItems.push(...resources);
  }
  return allItems;
}

export async function listSpotlightComments(
  limit?: number,
  continuationToken?: string | null
): Promise<CommentListResult> {
  const now = Date.now();
  const requestedLimit = normalizeLimit(limit, 12);

  // Use cache for first page requests (no continuation token)
  if (!continuationToken) {
    if (spotlightCache && now - spotlightCache.fetchedAt < CACHE_TTL_MS) {
      // Return from cache
      const items = spotlightCache.items.slice(0, requestedLimit);
      const hasMore = spotlightCache.items.length > requestedLimit;
      return {
        items,
        continuationToken: hasMore ? `offset:${requestedLimit}` : null,
      };
    }

    // Fetch all spotlight comments and cache them
    const allItems = await fetchAllSpotlightComments();
    spotlightCache = { items: allItems, fetchedAt: now };

    const items = allItems.slice(0, requestedLimit);
    const hasMore = allItems.length > requestedLimit;
    return {
      items,
      continuationToken: hasMore ? `offset:${requestedLimit}` : null,
    };
  }

  // Handle pagination from cache using offset
  if (continuationToken.startsWith('offset:') && spotlightCache && now - spotlightCache.fetchedAt < CACHE_TTL_MS) {
    const offset = parseInt(continuationToken.slice(7), 10) || 0;
    const items = spotlightCache.items.slice(offset, offset + requestedLimit);
    const hasMore = spotlightCache.items.length > offset + requestedLimit;
    return {
      items,
      continuationToken: hasMore ? `offset:${offset + requestedLimit}` : null,
    };
  }

  // Fallback to direct DB query for legacy continuation tokens
  const container = await commentsContainer();
  const queryOptions: any = {
    maxItemCount: requestedLimit,
    continuationToken: continuationToken || undefined,
    enableCrossPartitionQuery: true,
  };
  const iterator = container.items.query<ProductCommentDoc>(
    {
      query: 'SELECT * FROM c WHERE c.spotlight = true AND c.status = @status ORDER BY c._ts DESC',
      parameters: [{ name: '@status', value: 'approved' }],
    },
    queryOptions
  );
  const { resources = [], continuationToken: nextToken } = await iterator.fetchNext();
  return { items: resources, continuationToken: nextToken ?? null };
}

async function fetchAllApprovedComments(): Promise<ProductCommentDoc[]> {
  const container = await commentsContainer();
  const iterator = container.items.query<ProductCommentDoc>(
    {
      query: 'SELECT * FROM c WHERE c.status = @status ORDER BY c._ts DESC',
      parameters: [{ name: '@status', value: 'approved' }],
    },
    { enableCrossPartitionQuery: true } as any
  );
  const allItems: ProductCommentDoc[] = [];
  while (iterator.hasMoreResults()) {
    const { resources = [] } = await iterator.fetchNext();
    allItems.push(...resources);
  }
  return allItems;
}

export async function listApprovedComments(
  limit?: number,
  continuationToken?: string | null
): Promise<CommentListResult> {
  const now = Date.now();
  const requestedLimit = normalizeLimit(limit, 24);

  // Use cache for first page requests (no continuation token)
  if (!continuationToken) {
    if (approvedCommentsCache && now - approvedCommentsCache.fetchedAt < CACHE_TTL_MS) {
      // Return from cache
      const items = approvedCommentsCache.items.slice(0, requestedLimit);
      const hasMore = approvedCommentsCache.items.length > requestedLimit;
      return {
        items,
        continuationToken: hasMore ? `offset:${requestedLimit}` : null,
      };
    }

    // Fetch all approved comments and cache them
    const allItems = await fetchAllApprovedComments();
    approvedCommentsCache = { items: allItems, fetchedAt: now };

    const items = allItems.slice(0, requestedLimit);
    const hasMore = allItems.length > requestedLimit;
    return {
      items,
      continuationToken: hasMore ? `offset:${requestedLimit}` : null,
    };
  }

  // Handle pagination from cache using offset
  if (continuationToken.startsWith('offset:') && approvedCommentsCache && now - approvedCommentsCache.fetchedAt < CACHE_TTL_MS) {
    const offset = parseInt(continuationToken.slice(7), 10) || 0;
    const items = approvedCommentsCache.items.slice(offset, offset + requestedLimit);
    const hasMore = approvedCommentsCache.items.length > offset + requestedLimit;
    return {
      items,
      continuationToken: hasMore ? `offset:${offset + requestedLimit}` : null,
    };
  }

  // Fallback to direct DB query for legacy continuation tokens
  const container = await commentsContainer();
  const queryOptions: any = {
    maxItemCount: requestedLimit,
    continuationToken: continuationToken || undefined,
    enableCrossPartitionQuery: true,
  };
  const iterator = container.items.query<ProductCommentDoc>(
    {
      query: 'SELECT * FROM c WHERE c.status = @status ORDER BY c._ts DESC',
      parameters: [{ name: '@status', value: 'approved' }],
    },
    queryOptions
  );
  const { resources = [], continuationToken: nextToken } = await iterator.fetchNext();
  return { items: resources, continuationToken: nextToken ?? null };
}
