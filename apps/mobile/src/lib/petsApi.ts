// apps/mobile/src/lib/petsApi.ts
import { resolveApiBase } from '@/lib/api.base';
import { req } from '@/lib/api.extra';
import type { LegalAcceptanceMarker } from '@/lib/legalHelpers';

export type PetAsset = {
  id?: string;
  type: 'cartoon' | 'photo' | 'thumb' | string;
  assetUrl?: string;
  blobName?: string;
  jobId?: string;
  sourceBlobName?: string;
  prompt?: string;
  species?: string;
  createdAt: string;
  contentIpAcceptance?: LegalAcceptanceMarker;
};

export type PetDoc = {
  id: string;            // unique identifier
  accountId: string;     // partition key in DB
  petId?: string;
  userId?: string;
  name: string;
  species?: string;
  images?: string[];
  generatedAssets?: PetAsset[];
  createdAt: string;
  updatedAt?: string;
};

// What the screen wants
export type PetListItem = {
  id: string;
  petId: string;
  name: string;
  species?: string;
  assetUrl?: string;
  accountId?: string;
};

export type CreatePetPayload = Omit<PetDoc, 'id' | 'createdAt' | 'updatedAt'>;

// Minimal shape for partial updates to an existing pet
export type PetUpsertInput = {
  id: string;                      // existing pet id
  name?: string;
  species?: string;
  thumbnailImageUrl?: string;
  generatedAssets?: PetAsset[];         // server will append/dedupe if provided
};

export async function createPet(payload: CreatePetPayload): Promise<PetDoc> {
  const pet = await req(`/pets`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  return pet as PetDoc;
}

export async function upsertPet(input: PetUpsertInput) {
  // Use the same endpoint as create; server will detect & route to upsert.
  const res = await req('/pets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...input,
      __op: 'upsert',              // explicit signal; also handled heuristically server-side
    }),
  });

  return res as PetDoc;
}

function normalizeListFactory(base: string) {
  const trimmedBase = base.replace(/\/+$/, '');
  const imagesUrl = (blobName?: string, container?: string, accountId?: string) => {
    if (!blobName) return undefined;
    const params = new URLSearchParams();
    params.set('blob', blobName);
    if (container) params.set('container', container);
    if (accountId) params.set('accountId', accountId);
    return `${trimmedBase}/images?${params.toString()}`;
  };

  const extractThumbInfo = (url?: string): { blobName?: string; container?: string } => {
    if (!url || typeof url !== 'string') return {};
    try {
      const parsed = new URL(url);
      const blobParam = parsed.searchParams.get('blob');
      const containerParam = parsed.searchParams.get('container') ?? parsed.searchParams.get('c') ?? undefined;
      if (blobParam) {
        return {
          blobName: decodeURIComponent(blobParam),
          container: containerParam ? decodeURIComponent(containerParam) : undefined,
        };
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length >= 2) {
        const [containerSeg, ...rest] = segments;
        return {
          container: decodeURIComponent(containerSeg),
          blobName: decodeURIComponent(rest.join('/')),
        };
      }
    } catch {
      const blobMatch = /[?&]blob=([^&]+)/.exec(url);
      const containerMatch = /[?&](?:container|c)=([^&]+)/.exec(url);
      if (blobMatch) {
        return {
          blobName: decodeURIComponent(blobMatch[1]),
          container: containerMatch ? decodeURIComponent(containerMatch[1]) : undefined,
        };
      }
      const stripped = url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '');
      const segments = stripped.split('/').filter(Boolean);
      if (segments.length >= 2) {
        const [containerSeg, ...rest] = segments;
        return {
          container: decodeURIComponent(containerSeg),
          blobName: decodeURIComponent(rest.join('/')),
        };
      }
    }
    return {};
  };

  return (docs: any[]): PetListItem[] =>
    (docs || []).map((d) => {
      const id = String(d.id ?? '');
      const name = String(d.name ?? 'Untitled');
      const species = d.species ?? 'Other';
      const petId = d.petId;
      const accountId = typeof d.accountId === 'string' && d.accountId.trim() ? d.accountId.trim() : undefined;

      const { blobName, container } = extractThumbInfo(d.thumbnailImageUrl);
      const fallbackUrl = typeof d.thumbnailImageUrl === 'string' ? d.thumbnailImageUrl : undefined;
      const assetUrl = imagesUrl(blobName, container, accountId) ?? fallbackUrl;

      const item: PetListItem = { id, petId, name, species, assetUrl };
      if (accountId) item.accountId = accountId;
      return item;
    });
}

export async function listPets(params?: { limit?: number; cursor?: string | null }): Promise<{ items: PetListItem[]; nextCursor: string | null }> {
  const search = new URLSearchParams();
  if (params?.limit) {
    search.set('limit', String(params.limit));
  }
  if (params?.cursor) {
    search.set('cursor', params.cursor);
  }
  const qs = search.toString();
  const res = await req(`/pets/list${qs ? `?${qs}` : ''}`);
  const base = resolveApiBase();

  if (!res) {
    throw new Error(`List pets failed`);
  }

  const normalizeList = normalizeListFactory(base);
  if (Array.isArray(res)) {
    return { items: normalizeList(res), nextCursor: null };
  }
  const arr = Array.isArray(res?.items) ? res.items : [];
  const nextCursor = typeof res?.nextCursor === 'string' ? res.nextCursor : null;
  return { items: normalizeList(arr), nextCursor };
}


export async function deleteGalleryAssetsByPetId(petId: string): Promise<void> {
  const id = petId?.trim();
  if (!id) throw new Error("petId required");
  await req("/assets/delete", {
    method: "POST",
    body: JSON.stringify({ petId: id }),
  });
}

export async function deletePet(petId: string): Promise<void> {
  const id = petId?.trim();
  if (!id) throw new Error('petId required');

  await req(`/pets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

  await deleteGalleryAssetsByPetId(id);
}
