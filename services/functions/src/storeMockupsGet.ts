import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import { AccountResolutionError, requireAccountId } from './util/headers';
import { encodeCursor, decodeCursor } from './util/cursor';
import {
  getPetAsset,
  listAssetsForPet,
  listAssetsForAccount,
  type PetAsset,
  type AssetMockupEntry,
} from '@petapp/common';

const ASSETS_CONTAINER = process.env.ASSETS_CONTAINER || 'pet-assets';
const MOCKUP_CONTAINER = process.env.MOCKUP_CONTAINER || process.env.MOCKUP_ASSETS_CONTAINER || 'mockups';

function apiBaseFrom(req: HttpRequest) {
  const url = new URL(req.url);
  const hasApi = url.pathname.split('/').includes('api');
  return `${url.protocol}//${url.host}${hasApi ? '/api' : ''}`;
}

function buildImageUrl(base: string, container: string, blobName: string) {
  if (!blobName) return undefined;
  const c = encodeURIComponent(container);
  const b = encodeURIComponent(blobName);
  return `${base}/images?blob=${b}&container=${c}`;
}

type StoreMockupView = AssetMockupEntry & {
  imageUrls?: string[];
};

type StoreAssetView = {
  assetId: string;
  petId: string;
  petName?: string;
  species?: string;
  type?: string;
  assetUrl?: string;
  viewUrl?: string;
  updatedAt?: string;
  createdAt?: string;
  mockups: StoreMockupView[];
};

async function expandMockup(
  entry: AssetMockupEntry | undefined,
  imageBase: string
): Promise<StoreMockupView | null> {
  if (!entry) return null;
  const urls = new Set<string>();
  if (Array.isArray(entry.imageBlobNames)) {
    for (const blobName of entry.imageBlobNames) {
      const url = buildImageUrl(imageBase, MOCKUP_CONTAINER, blobName);
      if (url) urls.add(url);
    }
  }
  if (!urls.size && Array.isArray(entry.imageUrls)) {
    for (const url of entry.imageUrls) {
      if (typeof url === 'string' && url.trim()) {
        urls.add(url.trim());
      }
    }
  }
  return {
    ...entry,
    imageUrls: urls.size ? Array.from(urls) : undefined,
  };
}

async function toStoreAssetView(
  doc: PetAsset,
  imageBase: string
): Promise<StoreAssetView> {
  const mockups: StoreMockupView[] = [];
  const entries = doc.mockups ? Object.values(doc.mockups) : [];
  for (const entry of entries) {
    const mapped = await expandMockup(entry, imageBase);
    if (mapped) mockups.push(mapped);
  }
  let viewUrl = doc.blobName ? buildImageUrl(imageBase, ASSETS_CONTAINER, doc.blobName) : doc.assetUrl;
  return {
    assetId: doc.id,
    petId: doc.petId,
    petName: doc.petName,
    species: doc.species || (doc.meta as any)?.species,
    type: doc.type,
    assetUrl: doc.assetUrl,
    viewUrl,
    updatedAt: doc.updatedAt,
    createdAt: doc.createdAt,
    mockups,
  };
}

async function handleAssetScope(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const assetId = ((req.params as any)?.assetId || '').trim();
    if (!assetId) {
      return { status: 400, jsonBody: { error: 'assetId_required' } };
    }
    const asset = await getPetAsset(assetId, accountId);
    if (!asset || asset.deleted) {
      return { status: 404, jsonBody: { error: 'not_found' } };
    }
    const view = await toStoreAssetView(asset, apiBaseFrom(req));
    return {
      status: 200,
      jsonBody: { assets: [view], nextCursor: null },
    };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    console.error('[storeMockups] asset scope error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }
}

async function handlePetScope(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const petId = ((req.params as any)?.petId || '').trim();
    if (!petId) {
      return { status: 400, jsonBody: { error: 'petId_required' } };
    }
    const url = new URL(req.url);
    const limitParam = Number(url.searchParams.get('limit') || 40);
    const limit = Math.max(1, Math.min(120, Number.isFinite(limitParam) ? limitParam : 40));
    const cursorParam = url.searchParams.get('cursor');
    const decoded = cursorParam ? decodeCursor<{ token?: string }>(cursorParam) : null;
    const { items, continuation } = await listAssetsForPet(accountId, petId, {
      limit,
      cursor: decoded?.token || null,
    });
    const filtered = items.filter((doc) => !doc.deleted && (!doc.type || doc.type === 'cartoon'));
    const base = apiBaseFrom(req);
    const mapped = await Promise.all(filtered.map((doc) => toStoreAssetView(doc, base)));
    return {
      status: 200,
      jsonBody: {
        assets: mapped,
        nextCursor: continuation ? encodeCursor({ token: continuation }) : null,
      },
    };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    console.error('[storeMockups] pet scope error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }
}

async function handleGlobalScope(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const url = new URL(req.url);
    const limitParam = Number(url.searchParams.get('limit') || 40);
    const limit = Math.max(1, Math.min(120, Number.isFinite(limitParam) ? limitParam : 40));
    const cursorParam = url.searchParams.get('cursor');
    const decoded = cursorParam ? decodeCursor<{ token?: string }>(cursorParam) : null;
    const { items, continuation } = await listAssetsForAccount(accountId, {
      limit,
      cursor: decoded?.token || null,
      type: 'cartoon',
    });
    const filtered = items.filter((doc) => !doc.deleted && (!doc.type || doc.type === 'cartoon'));
    const base = apiBaseFrom(req);
    const mapped = await Promise.all(filtered.map((doc) => toStoreAssetView(doc, base)));
    return {
      status: 200,
      jsonBody: {
        assets: mapped,
        nextCursor: continuation ? encodeCursor({ token: continuation }) : null,
      },
    };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    console.error('[storeMockups] global scope error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }
}

app.http('store-asset-mockups', {
  route: 'store/assets/{assetId}',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: handleAssetScope,
});

app.http('store-pet-mockups', {
  route: 'store/pets/{petId}/mockups',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: handlePetScope,
});

app.http('store-global-mockups', {
  route: 'store/mockups',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: handleGlobalScope,
});
