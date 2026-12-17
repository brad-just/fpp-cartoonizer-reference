// services/functions/src/db/petAssets.ts
import type { Container } from '@azure/cosmos';
import { getContainers } from './client';
import {
  CosmosClient,
  PatchOperation,
  SqlQuerySpec,
} from '@azure/cosmos';
import type { MockupVariantStatus } from '../types';
import type { LegalAcceptanceMarker } from '../legal/types';

/**
 * Container: process.env.COSMOS_PETASSETS_CONTAINER (default: 'assets')
 * Partition key: /accountId  (owner/account id)
 */

export type PetAsset = {
  id: string;                 // assetId
  accountId: string;          // partition key
  petId: string;              // parent pet id
  petName?: string;           // pet name
  species?: string;           // pet species label (optional)
  type: 'cartoon' | 'photo' | 'thumb' | string;
  assetUrl?: string;          // ← optional for upsert compatibility
  blobName?: string;
  deleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  // Compatibility fields used by some callers:
  resultBlobName?: string;    // mapped into blobName when persisting
  sourceBlobName?: string;
  when?: string;              // mapped into createdAt when persisting (not stored)
  jobId?: string;
  createdAt: string;          // ISO
  updatedAt: string;          // ISO
  meta?: Record<string, unknown>;
  mockups?: Record<string, AssetMockupEntry>;
  contentIpAcceptance?: LegalAcceptanceMarker;
};

export type AssetMockupEntry = {
  key: string;
  productId: string;
  variantId: string;
  status: MockupVariantStatus;
  placeholderUrl?: string | null;
  imageUrls?: string[];
  imageBlobNames?: string[];
  imageContainer?: string;
  sourceAssetUrl?: string;
  updatedAt?: string;
  completedAt?: string;
  submittedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  failureCount?: number;
};

// ---------- container resolution (prefers your shared client.getContainers) ----------
let _container: Promise<Container> | null = null;
const nowIso = () => new Date().toISOString();

function parseConnString(conn: string): { endpoint: string; key: string } {
  const map: Record<string, string> = {};
  for (const part of conn.split(';')) {
    const p = part.trim(); if (!p) continue;
    const i = p.indexOf('=');
    if (i > 0) map[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).trim();
  }
  const endpoint = map['accountendpoint'];
  const key = map['accountkey'];
  if (!endpoint || !key) throw new Error('Invalid COSMOS_CONN_STRING (needs AccountEndpoint & AccountKey)');
  return { endpoint, key };
}

async function resolveViaSharedClient(containerId: string): Promise<Container | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore optional module
    const clientMod = await import('./client');
    if (typeof clientMod?.getContainers === 'function') {
      const containers = await clientMod.getContainers();
      const anyMap = containers as any;

      // Your client returns: { database, jobs, petAssets }
      if (anyMap?.petAssets) return anyMap.petAssets;

      // Fallback lookups
      if (containerId && anyMap?.[containerId]) return anyMap[containerId];
      const lc = containerId?.toLowerCase?.();
      if (lc && anyMap?.[lc]) return anyMap[lc];
    }
  } catch {
    // ignore; fall back to raw SDK
  }
  return null;
}

async function getAssetContainer(): Promise<Container> {
  if (_container) return _container;
  _container = (async () => {
    const containerId = process.env.COSMOS_PETASSETS_CONTAINER || 'assets';

    // Prefer repo’s pooled client
    const fromShared = await resolveViaSharedClient(containerId);
    if (fromShared) return fromShared;

    // Fallback to direct SDK
    const dbId =
      process.env.COSMOS_DB_ID ||
      process.env.COSMOS_DATABASE ||
      process.env.COSMOS_DB ||
      'petapp';

    const connStr = process.env.COSMOS_CONN_STRING;
    let client: CosmosClient;
    if (connStr) {
      const { endpoint, key } = parseConnString(connStr);
      client = new CosmosClient({ endpoint, key });
    } else {
      const endpoint = process.env.COSMOS_ENDPOINT || process.env.COSMOS_URL;
      const key = process.env.COSMOS_KEY || process.env.COSMOS_PRIMARY_KEY;
      if (!endpoint || !key) throw new Error('Set COSMOS_CONN_STRING or COSMOS_ENDPOINT/COSMOS_KEY');
      client = new CosmosClient({ endpoint, key });
    }

    const db = client.database(dbId);
    return db.container(containerId);
  })();
  return _container;
}

const newId = () =>
  (globalThis as any).crypto?.randomUUID?.() ??
  `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

// ---------- canonical functions ----------
/** Create & persist an asset document. */
export async function createPetAsset(
  asset: Omit<PetAsset, 'id' | 'createdAt' | 'updatedAt'>
): Promise<PetAsset> {
  const accountId = asset.accountId?.trim() ?? '';
  if (!accountId) throw new Error('accountId is required');
  if (!asset?.petId) throw new Error('petId is required');
  if (!asset?.assetUrl) throw new Error('assetUrl is required'); // create still requires URL

  const now = new Date().toISOString();
  const blobName = asset.blobName ?? asset.resultBlobName; // normalize
  const createdAt = (asset as any).createdAt ?? asset.when ?? now;

  // Build explicitly to avoid persisting compat-only fields
  let meta = { ...asset.meta } as Record<string, unknown> | undefined;
  if (asset.species) {
    if (meta) meta.species = asset.species;
    else meta = { species: asset.species };
  }

  const doc: PetAsset = {
    id: newId(),
    accountId,
    petId: asset.petId,
    petName: asset.petName,
    species: asset.species,
    type: asset.type ?? 'cartoon',
    assetUrl: asset.assetUrl,
    blobName,
    sourceBlobName: asset.sourceBlobName,
    jobId: asset.jobId,
    createdAt,
    updatedAt: createdAt,
    meta,
    contentIpAcceptance: asset.contentIpAcceptance,
  };

  const container = await getAssetContainer();
  const { resource } = await container.items.create<PetAsset>(doc);
  return resource ?? doc;
}

/** Upsert an asset (create if missing, replace if exists).
 *  assetUrl is OPTIONAL here for compatibility with workerCartoonize.
 *  We require at least one of: assetUrl OR blobName/resultBlobName.
 */
export async function upsertPetAsset(
  asset: Partial<PetAsset> & { accountId: string; petId: string; assetUrl?: string }
): Promise<PetAsset> {
  const accountId = asset.accountId.trim();
  if (!accountId) throw new Error('accountId is required');

  const now = new Date().toISOString();
  const blobName = asset.blobName ?? asset.resultBlobName; // normalize
  const createdAt = asset.createdAt ?? asset.when ?? now;

  if (!asset.assetUrl && !blobName) {
    throw new Error('upsertPetAsset requires assetUrl or blobName/resultBlobName');
  }

  let meta = { ...asset.meta } as Record<string, unknown> | undefined;
  if (asset.species) {
    if (meta) meta.species = asset.species;
    else meta = { species: asset.species };
  }

  const doc: PetAsset = {
    id: asset.id ?? newId(),
    accountId,
    petId: asset.petId,
    petName: asset.petName,
    species: asset.species,
    type: asset.type ?? 'cartoon',
    assetUrl: asset.assetUrl, // may be undefined on initial upsert
    blobName,
    sourceBlobName: asset.sourceBlobName,
    jobId: asset.jobId,
    createdAt,
    updatedAt: asset.updatedAt ?? now,
    meta,
    contentIpAcceptance: asset.contentIpAcceptance,
  };

  const container = await getAssetContainer();
  const { resource } = await container.items.upsert<PetAsset>(doc);
  return resource ?? doc;
}

export async function accountOwnsAssetBlob(accountId: string, blobName: string): Promise<boolean> {
  const trimmedAccount = accountId?.trim();
  const trimmedBlob = blobName?.trim();
  if (!trimmedAccount || !trimmedBlob) return false;

  const container = await getAssetContainer();
  const query: SqlQuerySpec = {
    query:
      'SELECT TOP 1 VALUE c.id FROM c WHERE c.accountId = @accountId AND c.blobName = @blobName AND (NOT IS_DEFINED(c.deleted) OR c.deleted = false)',
    parameters: [
      { name: '@accountId', value: trimmedAccount },
      { name: '@blobName', value: trimmedBlob },
    ],
  };

  const iterator = container.items.query<number>(query, {
    maxItemCount: 1,
    enableCrossPartitionQuery: true,
  } as any);
  const { resources } = await iterator.fetchNext();
  return Array.isArray(resources) && resources.length > 0;
}

export async function saveAssetMockupVariants(
  accountId: string,
  assetId: string,
  entries: AssetMockupEntry[]
): Promise<void> {
  if (!accountId || !assetId) return;
  if (!Array.isArray(entries) || !entries.length) return;

  const container = await getAssetContainer();
  try {
    // Use Cosmos DB patch operations to atomically update only the specific mockup entries
    // This avoids read-modify-write race conditions when multiple workers update concurrently
    const patchOps: PatchOperation[] = [];
    const now = nowIso();

    for (const entry of entries) {
      if (!entry) continue;
      const key = entry.key || `${entry.productId}:${entry.variantId}`;
      if (!key) continue;

      const mockupEntry = {
        ...entry,
        key,
        updatedAt: entry.updatedAt ?? now,
      };

      // Use set operation to update specific mockup entry
      // Path format: /mockups/key (need to escape special chars in key)
      const escapedKey = key.replace(/~/g, '~0').replace(/\//g, '~1');
      patchOps.push({
        op: 'set',
        path: `/mockups/${escapedKey}`,
        value: mockupEntry,
      });
    }

    // Also update the asset's updatedAt timestamp
    patchOps.push({
      op: 'set',
      path: '/updatedAt',
      value: now,
    });

    await container.item(assetId, accountId).patch(patchOps);
  } catch (err: any) {
    // If patch fails (e.g., mockups object doesn't exist), fall back to read-modify-write
    if (err?.code === 400 || err?.message?.includes('path')) {
      console.warn('[petAssets] patch failed, falling back to upsert', err?.message);
      try {
        const { resource } = await container.item(assetId, accountId).read<PetAsset>();
        if (!resource) return;
        const mockups = { ...(resource.mockups ?? {}) };
        for (const entry of entries) {
          if (!entry) continue;
          const key = entry.key || `${entry.productId}:${entry.variantId}`;
          if (!key) continue;
          mockups[key] = {
            ...(mockups[key] || { key }),
            ...entry,
            key,
            updatedAt: entry.updatedAt ?? nowIso(),
          };
        }
        const next: PetAsset = {
          ...resource,
          mockups,
          updatedAt: nowIso(),
        };
        await container.items.upsert(next, { disableAutomaticIdGeneration: true });
      } catch (fallbackErr) {
        console.warn('[petAssets] saveAssetMockupVariants fallback failed', fallbackErr);
      }
    } else {
      console.warn('[petAssets] saveAssetMockupVariants failed', err);
    }
  }
}

export async function getPetAsset(assetId: string, accountId: string): Promise<PetAsset | null> {
  const container = await getAssetContainer();
  try {
    const { resource } = await container.item(assetId, accountId).read<PetAsset>();
    return resource ?? null;
  } catch (err: any) {
    if (err?.code === 404) return null;
    throw err;
  }
}

/** List assets for a given pet (single-partition query). */
export async function listAssetsForPet(
  accountId: string,
  petId: string,
  options?: { limit?: number; cursor?: string | null }
): Promise<{ items: PetAsset[]; continuation?: string | null }> {
  const container = await getAssetContainer();
  const limitRequested = Number.isFinite(options?.limit) ? Math.floor(Number(options?.limit!)) : null;
  const limit = limitRequested && limitRequested > 0 ? Math.min(limitRequested, 120) : 40;
  const q = {
    query:
      'SELECT * FROM c WHERE c.accountId = @a AND c.petId = @p AND (NOT IS_DEFINED(c.deleted) OR c.deleted = false) ORDER BY c.createdAt DESC',
    parameters: [
      { name: '@a', value: accountId },
      { name: '@p', value: petId },
    ],
  };
  const queryOptions: any = {
    partitionKey: accountId,
    maxItemCount: limit,
  };
  if (options?.cursor) {
    queryOptions.continuationToken = options.cursor;
  }
  const iterator = container.items.query<PetAsset>(q, queryOptions);
  const { resources = [], continuationToken } = await iterator.fetchNext();
  return { items: resources, continuation: continuationToken ?? null };
}

export async function listAssetsForAccount(
  accountId: string,
  options?: { limit?: number; cursor?: string | null; type?: string }
): Promise<{ items: PetAsset[]; continuation?: string | null }> {
  const container = await getAssetContainer();
  const limitRequested = Number.isFinite(options?.limit) ? Math.floor(Number(options?.limit!)) : null;
  const limit = limitRequested && limitRequested > 0 ? Math.min(limitRequested, 120) : 40;
  const filters = [
    'c.accountId = @a',
    '(NOT IS_DEFINED(c.deleted) OR c.deleted = false)',
  ];
  const parameters: any[] = [{ name: '@a', value: accountId }];
  if (options?.type) {
    filters.push('c.type = @type');
    parameters.push({ name: '@type', value: options.type });
  }
  const query: SqlQuerySpec = {
    query: `SELECT * FROM c WHERE ${filters.join(' AND ')} ORDER BY c.createdAt DESC`,
    parameters,
  };
  const queryOptions: any = {
    partitionKey: accountId,
    maxItemCount: limit,
  };
  if (options?.cursor) {
    queryOptions.continuationToken = options.cursor;
  }
  const iterator = container.items.query<PetAsset>(query, queryOptions);
  const { resources = [], continuationToken } = await iterator.fetchNext();
  return { items: resources, continuation: continuationToken ?? null };
}

export async function softDeleteAssetsByIds(
  ids: string[],
  accountId: string,
  deletedBy: string
) {
  const assetContainer = await getAssetContainer(); // petAssets
  const { pets } = await getContainers();          // pets container
  const now = new Date().toISOString();
  const results: Array<{
    assetId: string;
    petId?: string;
    assetPatched?: boolean;
    petUpdated?: boolean;
    removedCount?: number;
    resource?: any;
  }> = [];

  for (const id of ids) {
    let petId: string | undefined;
    let assetDoc: any | undefined;
    let assetPatched = false;
    let petUpdated = false;
    let removedCount = 0;

    // 1) Soft-delete in petAssets (existing behavior)
    try {
      const ops: PatchOperation[] = [
        { op: "add", path: "/deleted", value: true },
        { op: "add", path: "/deletedAt", value: now },
        { op: "add", path: "/deletedBy", value: deletedBy },
        { op: "add", path: "/updatedAt", value: now },
        { op: "set", path: "/accountId", value: accountId },
      ];
      const r = await assetContainer.item(id, accountId).patch({ operations: ops });
      assetPatched = true;
      assetDoc = r.resource;
      petId = r.resource?.petId
    } catch {
      // Fallback to read/modify/upsert
      const { resource } = await assetContainer.item(id, accountId).read<any>();
      if (resource) {
        resource.deleted = true;
        resource.deletedAt = now;
        resource.deletedBy = deletedBy;
        resource.updatedAt = now;
        resource.accountId = accountId;
        const r = await assetContainer.items.upsert(resource);
        assetPatched = true;
        assetDoc = r.resource;
        petId = r.resource?.petId
      }
    }

    // 2) Remove from pets.generatedAssets (if we can resolve a petId)
    // We can still proceed without a fresh asset read by looking it up now:
    if (!petId) {
      // try to fetch once more to discover petId
      try {
        const { resource } = await assetContainer.item(id, accountId).read<any>();
        petId = resource?.petId
        assetDoc = resource ?? assetDoc;
      } catch { /* ignore */ }
    }

    if (petId) {
      const petItem = pets.item(petId, accountId);
      const { resource: pet } = await petItem.read<any>();
      if (pet && Array.isArray(pet.generatedAssets)) {
        // remove any generatedAssets entry that matches the "id" we’re deleting
        const before = pet.generatedAssets.length;
        pet.generatedAssets = pet.generatedAssets.filter((a: any) => !matchesAssetId(a, id));
        const after = pet.generatedAssets.length;
        removedCount = Math.max(0, before - after);

        if (removedCount > 0) {
          // Replace whole doc (simplest & reliable with arrays)
          const up = await pets.items.upsert(pet);
          petUpdated = true;
        }
      }
    }

    results.push({
      assetId: id,
      petId,
      assetPatched,
      petUpdated,
      removedCount,
      resource: assetDoc,
    });
  }

  return results;
}

/**
 * Match a generatedAssets entry to the "asset id" we’re deleting.
 * Primary: a.id === id
 * Fallbacks: a.jobId === id, a.blobName contains id, a.assetUrl contains id
 * (This keeps working even if your array entries don’t have an explicit `id`.)
 */
function matchesAssetId(a: any, id: string): boolean {
  if (!a) return false;
  if (String(a.id ?? "") === id) return true;
  if (String(a.jobId ?? "") === id) return true;

  const blobName = String(a.blobName ?? "");
  if (blobName === id || blobName.includes(id)) return true;

  const url = String(a.assetUrl ?? "");
  if (url.includes(id)) return true;

  return false;
}

/**
 * Delete-by-petId: query IDs in /accountId partition and reuse deleteByIds.
 * This avoids Bulk/Replace/Patch oddities and guarantees the partitionKey is a plain string.
 */
export async function softDeleteAssetsByPetId(petId: string, accountId: string, deletedBy: string) {
  // Force primitive strings just in case something passed a String object
  const pk = typeof accountId === "string" ? accountId : String(accountId);
  const p  = typeof petId  === "string" ? petId  : String(petId);

  const container = await getAssetContainer();

  const query: SqlQuerySpec = {
    query: `
      SELECT c.id
      FROM c
      WHERE c.accountId = @a
        AND IS_DEFINED(c.petId)
        AND IS_STRING(c.petId)
        AND c.petId = @p
        AND (NOT IS_DEFINED(c.deleted) OR c.deleted != true)
    `,
    parameters: [
      { name: "@a", value: pk },
      { name: "@p", value: p },
    ],
  };

  // NOTE: pass the single-partition option to keep RU low and avoid cross-partition pitfalls
  const { resources: rows } = await container
    .items.query<{ id: string }>(query, { partitionKey: pk })
    .fetchAll();

  const ids = (rows ?? []).map(r => r.id);
  if (ids.length === 0) return [];

  // Reuse the working id-based soft-delete (patch → fallback to upsert)
  return await deleteByIds(ids, pk, deletedBy);
}

// ---------- compatibility aliases (keep older imports working) ----------
export const create = createPetAsset;
export const add = createPetAsset;
export const upsert = upsertPetAsset;
export const getById = getPetAsset;
export const listByPet = async (accountId: string, petId: string, limit = 40, cursor?: string | null) => {
  const { items } = await listAssetsForPet(accountId, petId, { limit, cursor });
  return items;
};
export const list = listByPet;
export const deleteByIds = softDeleteAssetsByIds;
export const deleteByPetId = softDeleteAssetsByPetId;

// Default export for modules that do `import assets from './petAssets'`
export default {
  createPetAsset,
  upsertPetAsset,
  getPetAsset,
  listAssetsForPet,
  create,
  add,
  upsert,
  listByPet,
  list,
  deleteByIds,
  deleteByPetId,
};
