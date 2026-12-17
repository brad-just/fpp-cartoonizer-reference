import type { MockupBatchDoc } from '../../src/types';

jest.mock('../../src/db/client', () => ({
  getContainers: jest.fn(),
}));

jest.mock('../../src/db/petAssets', () => ({
  saveAssetMockupVariants: jest.fn(),
}));

const { getContainers } = jest.requireMock('../../src/db/client') as {
  getContainers: jest.MockedFunction<() => Promise<any>>;
};

const { saveAssetMockupVariants } = jest.requireMock('../../src/db/petAssets') as {
  saveAssetMockupVariants: jest.Mock;
};

const makeBatch = (): MockupBatchDoc => ({
  id: 'batch-1',
  accountId: 'acct-1',
  cartoonAssetId: 'asset-1',
  status: 'processing',
  requestedVariants: ['prod:1'],
  products: [
    {
      key: 'prod:1',
      productId: 'prod',
      variantId: '1',
      status: 'rendering',
      updatedAt: 'old',
      createdAt: 'old',
    },
    {
      key: 'prod:2',
      productId: 'prod',
      variantId: '2',
      status: 'complete',
      updatedAt: 'old',
      createdAt: 'old',
      imageBlobNames: ['existing.png'],
    },
  ],
  createdAt: 'old',
  updatedAt: 'old',
});

function createContainer(overrides?: { read?: jest.Mock; upsert?: jest.Mock }) {
  const read = overrides?.read ?? jest.fn().mockResolvedValue({ resource: makeBatch() });
  const item = jest.fn(() => ({ read }));
  const upsert = overrides?.upsert ?? jest.fn(async (doc) => doc);
  const container = { item, items: { upsert } };
  const database = { container: jest.fn(() => container) };
  getContainers.mockResolvedValue({ mockupBatches: container, database });
  return { container, read, upsert };
}

describe('db/mockupBatches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns batches via getMockupBatch and handles 404s', async () => {
    const { read } = createContainer();
    const { getMockupBatch } = await import('../../src/db/mockupBatches');

    const found = await getMockupBatch('batch-1', 'acct-1');
    expect(found?.id).toBe('batch-1');
    expect(read).toHaveBeenCalled();

    read.mockRejectedValueOnce({ code: 404 });
    const missing = await getMockupBatch('missing', 'acct-1');
    expect(missing).toBeNull();
  });

  it('upserts mockup batches with refreshed timestamps', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-03-01T00:00:00.000Z'));
    const batch = makeBatch();
    const { upsert } = createContainer();
    const { upsertMockupBatch } = await import('../../src/db/mockupBatches');

    const saved = await upsertMockupBatch(batch);

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ updatedAt: '2024-03-01T00:00:00.000Z' }), { disableAutomaticIdGeneration: true });
    expect(saved.updatedAt).toBe('2024-03-01T00:00:00.000Z');
    jest.useRealTimers();
  });

  it('deriveBatchStatus reflects variant combinations', async () => {
    const { deriveBatchStatus } = await import('../../src/db/mockupBatches');
    expect(deriveBatchStatus([{ status: 'complete' } as any])).toBe('complete');
    expect(deriveBatchStatus([{ status: 'failed' } as any])).toBe('failed');
    expect(deriveBatchStatus([{ status: 'complete' } as any, { status: 'failed' } as any])).toBe('failed');
    expect(deriveBatchStatus([{ status: 'submitted' } as any])).toBe('processing');
    expect(deriveBatchStatus([] as any)).toBe('pending');
  });

  it('updateVariant merges state and syncs asset variants', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-03-02T00:00:00.000Z'));
    const batch = makeBatch();
    const { upsert } = createContainer({ upsert: jest.fn(async (doc) => doc) });
    const { updateVariant } = await import('../../src/db/mockupBatches');

    const updated = await updateVariant(batch, 'prod:1', {
      status: 'complete',
      imageBlobNames: ['new.png'],
      imageUrls: ['https://cdn/new.png'],
      completedAt: 'now',
    });

    expect(upsert).toHaveBeenCalled();
    expect(updated).not.toBeNull();
    expect(updated!.status).toBe('complete');
    expect(saveAssetMockupVariants).toHaveBeenCalledWith('acct-1', 'asset-1', [
      expect.objectContaining({
        key: 'prod:1',
        imageBlobNames: ['new.png'],
        imageContainer: 'mockups',
      }),
    ]);
    jest.useRealTimers();
  });
});
