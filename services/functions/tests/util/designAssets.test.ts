import { ensureDesignAspect, extractPlacementDimensions } from '../../src/util/designAssets';

jest.mock('@petapp/common', () => ({
  blobService: {
    getContainerClient: jest.fn(() => ({
      getBlockBlobClient: jest.fn(() => ({
        exists: jest.fn().mockResolvedValue(false),
        uploadData: jest.fn().mockResolvedValue(undefined),
      })),
      createIfNotExists: jest.fn(),
    })),
  },
  makeReadUrl: jest.fn(async (_container: string, blobName: string) => `https://cdn/${blobName}`),
  extractBlobNameFromUrl: jest.fn(() => 'source/blob.png'),
}));

jest.mock('sharp', () => {
  const sharpMock = jest.fn(() => ({
    metadata: jest.fn().mockResolvedValue({ width: 1000, height: 1000 }),
    resize: jest.fn().mockReturnThis(),
    png: jest.fn().mockReturnThis(),
    toBuffer: jest.fn().mockResolvedValue(Buffer.from('resized')),
  }));
  return sharpMock;
});

const { blobService, makeReadUrl } = jest.requireMock('@petapp/common') as {
  blobService: {
    getContainerClient: jest.Mock;
  };
  makeReadUrl: jest.MockedFunction<(container: string, blobName: string, minutes: number) => Promise<string>>;
};

describe('util/designAssets ensureDesignAspect', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new TextEncoder().encode('image-data').buffer,
    })) as any;
  });

  it('returns source URL when tolerance satisfied', async () => {
    const result = await ensureDesignAspect({
      sourceUrl: 'https://cdn/source.png',
      targetWidth: 1000,
      targetHeight: 999, // diff under default tolerance
    });
    expect(result.url).toBe('https://cdn/source.png');
  });

  it('uploads resized asset when ratios differ and returns SAS URL', async () => {
    const result = await ensureDesignAspect({
      sourceUrl: 'https://cdn/source.png',
      targetWidth: 2000,
      targetHeight: 1000,
      sourceBlobName: 'source/blob.png',
      container: 'custom',
      sasMinutes: 60,
    });

    expect(makeReadUrl).toHaveBeenCalled();
    expect(result.url).toContain('https://cdn/design-derived/');
    expect(result.blobName).toMatch(/design-derived/);
  });
});

describe('util/designAssets extractPlacementDimensions', () => {
  it('pulls width/height from position object', () => {
    expect(extractPlacementDimensions({ width: 10, height: 20 })).toEqual({ width: 10, height: 20 });
    expect(extractPlacementDimensions({ area_width: '30', area_height: '40' })).toEqual({ width: 30, height: 40 });
    expect(extractPlacementDimensions(null)).toBeNull();
  });
});
