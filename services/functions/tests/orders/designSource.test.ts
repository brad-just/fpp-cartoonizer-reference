jest.mock('@petapp/common', () => ({
  blobService: { url: 'http://127.0.0.1:10000/devstoreaccount1/' },
  makeReadUrl: jest.fn(async (container: string, blob: string) => `https://signed/${container}/${blob}`),
  getMockupBatch: jest.fn(async () => null),
  accountOwnsAssetBlob: jest.fn(async (accountId: string, blob: string) => accountId === 'me' && blob === 'pet-1/job.png'),
}));

import { buildPrintfulItems, parseStorageUrl } from '../../src/ordersShared';

const item = (assetUrl: string, metadata: Record<string, unknown> = {}) =>
  ({
    id: 'ci_1',
    productId: 'p',
    variant: 'v',
    title: 't',
    qty: 1,
    unitPrice: 100,
    assetUrl,
    metadata: { printful: { variantId: 1 }, ...metadata },
  }) as any;

const own = 'https://api.test/api/images?blob=pet-1%2Fjob.png&container=pet-assets';

describe('cart design sources', () => {
  it('accepts a saved asset of the account', async () => {
    const [result] = await buildPrintfulItems('me', [item(own, { sourceAssetUrl: own })]);
    expect(result.files[0].url).toBe('https://signed/pet-assets/pet-1/job.png');
  });

  it('accepts an asset of another account the caller holds', async () => {
    const [result] = await buildPrintfulItems('second', [item(own, { sourceAssetUrl: own })], ['me']);
    expect(result.files[0].url).toBe('https://signed/pet-assets/pet-1/job.png');
  });

  it.each([
    ['another account file', { sourceAssetUrl: 'https://x.blob.core.windows.net/pet-images/uploads/them/a.png' }],
    ['another account blob name', { sourceAssetBlobName: 'uploads/them/a.png' }],
    ['an external URL', { sourceAssetUrl: 'https://attacker.example/a.png' }],
  ])('refuses %s', async (_label, metadata) => {
    await expect(buildPrintfulItems('me', [item(own, metadata)])).rejects.toThrow('asset_not_allowed');
  });

  it('refuses an external cart image when there is no other source', async () => {
    await expect(buildPrintfulItems('me', [item('http://169.254.169.254/latest')])).rejects.toThrow('asset_not_allowed');
  });

  it('recognises a local storage endpoint', () => {
    expect(parseStorageUrl('http://127.0.0.1:10000/devstoreaccount1/pet-images/uploads/me/a.png')).toEqual({
      container: 'pet-images',
      blobName: 'uploads/me/a.png',
    });
  });
});
