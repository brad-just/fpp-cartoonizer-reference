// services/functions/src/db/pets.ts
import type { Container } from '@azure/cosmos';
import { CosmosClient } from '@azure/cosmos';
import type { LegalAcceptanceMarker } from '../legal/types';

/**
 * Container: process.env.COSMOS_PETS_CONTAINER (default: 'pets')
 * Partition key: /accountId  (owner/account id)
 */

export type PetAsset = {
  id?: string;
  type: 'cartoon' | 'photo' | 'thumb' | string;
  assetUrl: string;
  blobName?: string;
  jobId?: string;
  createdAt: string;
  contentIpAcceptance?: LegalAcceptanceMarker;
};

export type Pet = {
  id?: string;               // id (unique within partition)
  accountId: string;         // partition key
  userId?: string;          // optional, for authenticated users
  name: string;
  species?: string;
  thumbnailImageUrl?: string;
  generatedAssets?: PetAsset[];
  createdAt: string;
  updatedAt?: string;
};

type PetUpsert = {
  accountId: string;
  id: string;
  userId?: string;
  name?: string;
  species?: string;
  thumbnailImageUrl?: string;
  generatedAssets?: any[];
};

export type CreatePetInput = {
  accountId: string;
  userId?: string;
  petId?: string;
  name: string;
  species?: string;
  thumbnailImageUrl?: string;
  generatedAssets?: PetAsset[];
};

// ---------- container resolution (try shared client.getContainers; otherwise raw SDK) ----------
let _container: Promise<Container> | null = null;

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
    const clientMod = await import('@petapp/common');
    if (typeof clientMod?.getContainers === 'function') {
      const containers = await clientMod.getContainers();
      const anyMap = containers as any;

      // Use 'pets' if the shared client exposes it; otherwise fall through.
      if (anyMap?.pets) return anyMap.pets;

      // Try dynamic keys carefully
      if (containerId && anyMap?.[containerId]) return anyMap[containerId];
      const lc = containerId?.toLowerCase?.();
      if (lc && anyMap?.[lc]) return anyMap[lc];
    }
  } catch {
    // ignore; fall back to raw SDK
  }
  return null;
}

async function getPetsContainer(): Promise<Container> {
  if (_container) return _container;

  _container = (async () => {
    const containerId = process.env.COSMOS_PETS_CONTAINER || 'pets';

    // Prefer repo’s shared client if it has a 'pets' container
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

// ---------- canonical functions ----------
export async function createPet(input: CreatePetInput): Promise<Pet> {
  const accountId = input.accountId;
  if (!accountId) throw new Error('accountId is required');
  if (!input?.name) throw new Error('name is required');

  const now = new Date().toISOString();
  const container = await getPetsContainer();
  const petId = input.petId;

  // If a pet already exists for (accountId, petId), DO NOT overwrite it.
  // Only update updatedAt and append any new generatedAssets.
  if (petId) {
    try {
      const { resource: existing } = await container.item(petId, accountId).read<Pet>();
      if (existing) {
        const incoming = Array.isArray(input.generatedAssets) ? input.generatedAssets : [];
        const existingAssets = Array.isArray(existing.generatedAssets) ? existing.generatedAssets : [];

        const keyOf = (a: any) => String(a?.jobId ?? a?.blobName ?? a?.id ?? JSON.stringify(a));
        const seen = new Set(existingAssets.map(keyOf));
        const toAppend = incoming.filter((a) => !seen.has(keyOf(a)));

        const updated: Pet = {
          ...existing, // keep everything else identical
          generatedAssets: toAppend.length ? [...existingAssets, ...toAppend] : existingAssets,
          thumbnailImageUrl: input.thumbnailImageUrl ?? existing.thumbnailImageUrl,
          updatedAt: now,
        };

        const { resource } = await container.items.upsert<Pet>({
          ...updated,
          accountId,
        });
        return resource ?? updated;
      }
    } catch {
      // not found or read error → fall through to create
    }
  }

  // Create-new behavior remains unchanged
  const doc: Pet = {
    id: petId,
    accountId,
    userId: input.userId,
    name: input.name.trim(),
    species: input.species || 'Other',
    thumbnailImageUrl: input.thumbnailImageUrl,
    generatedAssets: Array.isArray(input.generatedAssets) ? input.generatedAssets : [],
    createdAt: now,
    updatedAt: now,
  };

  const { resource } = await container.items.create<Pet>(doc);
  return resource ?? doc;
}

export async function getPet(accountId: string, petId: string): Promise<Pet | null> {
  const container = await getPetsContainer();
  try {
    const { resource } = await container.item(petId, accountId).read<Pet>();
    return resource ?? null;
  } catch {
    return null;
  }
}

export async function listPetsByAccountId(
  accountId: string,
  limit = 10,
  cursor?: string | null
): Promise<{ items: Pet[]; continuation?: string | null }> {
  const { items, continuation } = await listPetsByAccountIds([accountId], { limit, cursor });
  return { items, continuation };
}

export async function listPetsByAccountIds(
  accountIds: string[],
  options?: { limit?: number; cursor?: string | null }
): Promise<{ items: Pet[]; continuation?: string | null }> {
  if (!accountIds?.length) {
    return { items: [], continuation: null };
  }

  const container = await getPetsContainer();
  const limitRequested = Number.isFinite(options?.limit) ? Math.floor(Number(options?.limit!)) : null;
  const limit = limitRequested && limitRequested > 0 ? Math.min(limitRequested, 100) : 10;

  if (accountIds.length === 1) {
    const accountId = accountIds[0];
    const query = {
      query: 'SELECT * FROM c WHERE c.accountId = @id ORDER BY c.createdAt DESC',
      parameters: [{ name: '@id', value: accountId }],
    };
    const queryOptions: any = {
      partitionKey: accountId,
      maxItemCount: limit,
    };
    if (options?.cursor) {
      queryOptions.continuationToken = options.cursor;
    }
    const iterator = container.items.query<Pet>(query, queryOptions);
    const { resources = [], continuationToken } = await iterator.fetchNext();
    return { items: resources, continuation: continuationToken ?? null };
  }

  const query = {
    query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@accountIds, c.accountId) ORDER BY c.createdAt DESC',
    parameters: [{ name: '@accountIds', value: accountIds }],
  };

  const queryOptions: any = {
    maxItemCount: limit,
    enableCrossPartitionQuery: true,
  };
  if (options?.cursor) {
    queryOptions.continuationToken = options.cursor;
  }

  const iterator = container.items.query<Pet>(query, queryOptions);
  const { resources = [], continuationToken } = await iterator.fetchNext();

  return { items: resources, continuation: continuationToken ?? null };
}

export async function upsertPet(input: PetUpsert): Promise<Pet> {
  const accountId = input.accountId;
  if (!accountId) throw new Error('accountId is required');
  if (!input?.id) throw new Error('id is required');

  const now = new Date().toISOString();
  const container = await getPetsContainer();

  // Read existing; if missing, we safely create with minimal defaults.
  let existing: Pet | null = null;
  try {
    const { resource } = await container.item(input.id, accountId).read<Pet>();
    existing = resource ?? null;
  } catch {
    existing = null;
  }

  if (!existing) {
    // Graceful fallback: create a new record with whatever fields we have.
    const doc: Pet = {
      id: input.id,
      accountId,
      userId: input.userId,
      name: input.name || 'Unnamed',
      species: input.species || 'Other',
      thumbnailImageUrl: input.thumbnailImageUrl,
      generatedAssets: Array.isArray(input.generatedAssets) ? input.generatedAssets : [],
      createdAt: now,
      updatedAt: now,
    };
    const { resource } = await container.items.create<Pet>(doc);
    return resource ?? doc;
  }

  // Merge generatedAssets by appending and de-duplicating
  const mergeAssets = (
    current: any[] | undefined,
    incoming: any[] | undefined
  ): any[] => {
    const base = Array.isArray(current) ? current : [];
    const add = Array.isArray(incoming) ? incoming : [];
    if (add.length === 0) return base;

    const keyOf = (a: any) => String(a?.jobId ?? a?.blobName ?? a?.id ?? JSON.stringify(a));
    const seen = new Set(base.map(keyOf));
    const toAppend = add.filter((a) => !seen.has(keyOf(a)));
    return toAppend.length ? [...base, ...toAppend] : base;
  };

  const updated: Pet = {
    ...existing, // keep everything else
    name: input.name ?? existing.name,
    species: input.species ?? existing.species,
    thumbnailImageUrl: input.thumbnailImageUrl ?? existing.thumbnailImageUrl,
    generatedAssets: mergeAssets(existing.generatedAssets, input.generatedAssets),
    updatedAt: now, // always bump on any upsert
  };

  const { resource } = await container.items.upsert<Pet>({
    ...updated,
    accountId,
  });
  return resource ?? updated;
}

export async function deletePet(accountId: string, petId: string): Promise<boolean> {
  if (!accountId || !petId) throw new Error('accountId and petId are required');
  const container = await getPetsContainer();
  try {
    const res = await container.item(petId, accountId).delete<any>();
    // cosmos sdk returns a statusCode; consider 2xx success
    const code = (res as any)?.statusCode ?? 204;
    return code >= 200 && code < 300;
  } catch {
    return false;
  }
}

// ---------- compatibility aliases ----------
export const create = createPet;
export const get = getPet;
export const listByOwner = async (accountId: string, limit = 10) => {
  const { items } = await listPetsByAccountId(accountId, limit);
  return items;
};
export const list = listByOwner;
export const listMany = async (accountIds: string[], options?: { limit?: number; cursor?: string | null }) => {
  const { items } = await listPetsByAccountIds(accountIds, options);
  return items;
};
export const upsert = upsertPet;

// Default export for modules that do `import pets from './pets'`
export default {
  createPet,
  getPet,
  listPetsByAccountId,
  listPetsByAccountIds,
  upsertPet,
  create,
  get,
  listByOwner,
  list,
  listMany,
  upsert,
  deletePet
};
