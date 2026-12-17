import type { MockupBatchDoc } from '../../src/types';
import { toMockupBatchView } from '../../src/mockupsShared';

jest.mock('@petapp/common', () => ({
  makeReadUrl: jest.fn(),
}));

const { makeReadUrl } = jest.requireMock('@petapp/common') as {
  makeReadUrl: jest.MockedFunction<(container: string, blobName: string, expiresIn: number) => Promise<string>>;
};

describe('mockupsShared.toMockupBatchView', () => {
  beforeEach(() => {
    makeReadUrl.mockReset();
    makeReadUrl.mockImplementation(async (_container, blobName) => `https://cdn.test/${blobName}`);
  });

  it('merges blob urls with existing urls and surfaces placeholders', async () => {
    const batch: MockupBatchDoc = {
      id: 'batch-1',
      accountId: 'acct-1',
      cartoonAssetId: 'asset-1',
      status: 'processing',
      requestedVariants: ['prod:1'],
      placeholderUrl: 'https://placeholder/batch.png',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
      products: [
        {
          key: 'prod:1',
          productId: 'prod',
          variantId: '1',
          status: 'rendering',
          placeholderUrl: null,
          imageBlobNames: ['design/a.png', 'design/b.png'],
          imageUrls: ['https://existing.test/a.png', 'https://existing.test/a.png'],
          updatedAt: '2024-01-01T00:00:00.000Z',
          createdAt: '2024-01-01T00:00:00.000Z',
          submittedAt: undefined,
          completedAt: undefined,
        },
      ],
    };

    const view = await toMockupBatchView(batch);

    expect(makeReadUrl).toHaveBeenCalledWith('mockups', 'design/a.png', 240);
    expect(makeReadUrl).toHaveBeenCalledWith('mockups', 'design/b.png', 240);

    expect(view).toMatchObject({
      batchId: 'batch-1',
      status: 'processing',
      requestedVariants: ['prod:1'],
    });

    expect(view.products[0]).toMatchObject({
      key: 'prod:1',
      placeholderUrl: 'https://placeholder/batch.png',
      imageBlobNames: ['design/a.png', 'design/b.png'],
      imageContainer: 'mockups',
      imageUrls: ['https://cdn.test/design/a.png', 'https://cdn.test/design/b.png', 'https://existing.test/a.png'],
    });
  });
});
