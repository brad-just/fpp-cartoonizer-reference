// services/functions/src/galleryGet.ts
import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { getContainers } from '@petapp/common';
import { AccountResolutionError, requireAccountIds } from './util/headers';
import { encodeCursor, decodeCursor } from './util/cursor';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization, x-pet-id',
};

function coalescePetId(req: HttpRequest): string {
  const u = new URL(req.url);
  const fromParam = (u.searchParams.get('petId') || '').trim();
  const fromHeader = (req.headers.get('x-pet-id') || '').trim();
  const fromPath = ((req as any).params?.petId || '').trim(); // if you ever add {petId?} in route
  return fromParam || fromHeader || fromPath || '';
}

function apiBaseFrom(req: HttpRequest) {
  const u = new URL(req.url);
  const hasApi = u.pathname.split('/').includes('api');
  return `${u.protocol}//${u.host}${hasApi ? '/api' : ''}`;
}

const clean = (v?: string) => {
  if (!v) return undefined;
  const t = String(v).trim();
  const bad = t.toLowerCase();
  return bad === 'undefined' || bad === 'null' ? undefined : t;
};

app.http('gallery-get', {
  route: 'gallery/{petId?}', // supports /gallery and /gallery/{petId}
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') return { status: 204, headers: CORS };

    let accountIds: string[];
    try {
      accountIds = await requireAccountIds(req);
    } catch (err: any) {
      if (err instanceof AccountResolutionError) {
        return { status: 401, jsonBody: { error: 'unauthorized' }, headers: CORS };
      }
      throw err;
    }

    const url = new URL(req.url);
    const rawPetId = coalescePetId(req);
    const petId = rawPetId.trim();
    const hasPetFilter = !!petId;
    const pLower = petId.toLowerCase();
    const limitQ = Number(url.searchParams.get('limit') || 40);
    const limit = Math.max(1, Math.min(120, Number.isFinite(limitQ) ? limitQ : 40));
    const cursorParam = url.searchParams.get('cursor');
    const cursorDecoded = cursorParam ? decodeCursor<{ token?: string }>(cursorParam) : null;
    const continuationToken = cursorDecoded?.token || null;

    const { petAssets } = await getContainers();
    const apiBase = apiBaseFrom(req);
    const container = process.env.ASSETS_CONTAINER || process.env.BLOB_CONTAINER || 'pet-assets';

    const mapDoc = (doc: any) => {
      const docAccountId = doc.accountId ? String(doc.accountId) : accountIds[0];
      const accountParam = docAccountId ? `&accountId=${encodeURIComponent(docAccountId)}` : '';
      const hasSas = typeof doc?.assetUrl === 'string' && /[?&]sig=/.test(doc.assetUrl);
      const viewUrl = doc?.blobName
        ? `${apiBase}/images?blob=${encodeURIComponent(doc.blobName)}${container ? `&container=${encodeURIComponent(container)}` : ''}${accountParam}`
        : undefined;
      const createdAt = doc?.createdAt || (doc?._ts ? new Date(doc._ts * 1000).toISOString() : undefined);

      return {
        id: String(doc.id),
        petId: String(doc.petId ?? ''),
        petName: clean(doc?.petName),
        species: clean(doc?.species) || clean((doc?.meta as any)?.species),
        petSpecies: clean(doc?.species) || clean((doc?.meta as any)?.species),
        type: doc?.type ?? 'cartoon',
        blobName: doc?.blobName,
        assetUrl: hasSas ? doc.assetUrl : undefined,
        viewUrl,
        createdAt,
        accountId: docAccountId,
      };
    };
    const parameters: any[] = [{ name: '@accountIds', value: accountIds }];
    if (hasPetFilter) {
      parameters.push({ name: '@petId', value: pLower });
    }

    const queryText = [
      'SELECT * FROM c',
      'WHERE ARRAY_CONTAINS(@accountIds, c.accountId)',
      'AND (NOT IS_DEFINED(c.deleted) OR c.deleted = false)',
      hasPetFilter ? 'AND LOWER(c.petId) = @petId' : '',
      'ORDER BY c._ts DESC',
    ].filter(Boolean).join(' ');

    const query = { query: queryText, parameters };
    const queryOptions: any = {
      maxItemCount: limit,
      enableCrossPartitionQuery: true,
    };
    if (continuationToken) {
      queryOptions.continuationToken = continuationToken;
    }

    const iterator = petAssets.items.query<any>(query, queryOptions);
    const { resources = [], continuationToken: nextToken } = await iterator.fetchNext();
    const items = resources.map((doc) => mapDoc(doc));

    return {
      status: 200,
      jsonBody: {
        items,
        nextCursor: nextToken ? encodeCursor({ token: nextToken }) : null,
      },
      headers: CORS,
    };
  },
});
