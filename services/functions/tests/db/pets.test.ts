import type { Pet } from '../../src/db/pets';

jest.mock('@petapp/common', () => ({
  getContainers: jest.fn(),
}));

const { getContainers } = jest.requireMock('@petapp/common') as {
  getContainers: jest.MockedFunction<() => Promise<{ pets: any }>>;
};

function mockPetsContainer(overrides?: {
  read?: jest.Mock;
  upsert?: jest.Mock;
  create?: jest.Mock;
  query?: jest.Mock;
}) {
  const read = overrides?.read ?? jest.fn().mockResolvedValue({ resource: null });
  const item = jest.fn(() => ({ read, patch: jest.fn(), delete: jest.fn().mockResolvedValue({ statusCode: 204 }) }));
  const create = overrides?.create ?? jest.fn().mockResolvedValue({ resource: undefined });
  const upsert = overrides?.upsert ?? jest.fn().mockResolvedValue({ resource: undefined });
  const query =
    overrides?.query ??
    jest.fn(() => ({
      fetchNext: jest.fn().mockResolvedValue({ resources: [], continuationToken: null }),
    }));
  const container = {
    item,
    items: { create, upsert, query },
  };
  getContainers.mockResolvedValue({ pets: container });
  return { container, read, item, create, upsert, query };
}

async function loadPetsModule(contextOverrides?: Parameters<typeof mockPetsContainer>[0]) {
  const ctx = mockPetsContainer(contextOverrides);
  let mod: typeof import('../../src/db/pets');
  await jest.isolateModulesAsync(async () => {
    mod = await import('../../src/db/pets');
  });
  return { mod: mod!, ...ctx };
}

describe('db/pets', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('creates a new pet when no existing record is found', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-04-01T00:00:00.000Z'));
    const { mod, create } = await loadPetsModule();

    const pet = await mod.createPet({ accountId: 'acct-1', name: 'Fido' });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'acct-1',
        name: 'Fido',
        species: 'Other',
        createdAt: '2024-04-01T00:00:00.000Z',
      })
    );
    expect(pet.name).toBe('Fido');
    jest.useRealTimers();
  });

  it('upsertPet merges generated assets and updates metadata', async () => {
    const existing: Pet = {
      id: 'pet-1',
      accountId: 'acct-1',
      name: 'Fido',
      species: 'Dog',
      generatedAssets: [{ id: 'asset-1', type: 'photo', assetUrl: 'url', createdAt: 'old' }],
      createdAt: 'old',
      updatedAt: 'old',
    };
    const read = jest.fn().mockResolvedValue({ resource: existing });
    const upsert = jest.fn().mockResolvedValue({ resource: undefined });
    const { mod } = await loadPetsModule({ read, upsert });

    const updated = await mod.upsertPet({
      accountId: 'acct-1',
      id: 'pet-1',
      name: 'Buddy',
      generatedAssets: [{ id: 'asset-2', type: 'cartoon', assetUrl: 'new', createdAt: 'now' }],
    });

    expect(read).toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Buddy',
        generatedAssets: [
          { id: 'asset-1', type: 'photo', assetUrl: 'url', createdAt: 'old' },
          { id: 'asset-2', type: 'cartoon', assetUrl: 'new', createdAt: 'now' },
        ],
      })
    );
    expect(updated.name).toBe('Buddy');
  });

  it('listPetsByAccountId issues a partitioned query and returns continuation', async () => {
    const fetchNext = jest.fn().mockResolvedValue({ resources: [{ id: 'pet-99' }], continuationToken: 'token' });
    const query = jest.fn(() => ({ fetchNext }));
    const { mod } = await loadPetsModule({ query });

    const result = await mod.listPetsByAccountId('acct-1', 5, 'cursor-1');

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ parameters: [{ name: '@id', value: 'acct-1' }] }),
      expect.objectContaining({ partitionKey: 'acct-1', maxItemCount: 5, continuationToken: 'cursor-1' })
    );
    expect(result.items[0]).toEqual({ id: 'pet-99' });
    expect(result.continuation).toBe('token');
  });
});
