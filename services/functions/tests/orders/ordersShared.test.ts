jest.mock('@petapp/common', () => ({}));
jest.mock('@petapp/common', () => ({
  makeReadUrl: jest.fn(async (container: string, blob: string) => `https://storage/${container}/${blob}`),
}));

import { ensureAssetUrl, resolveAssetUrl, toCents } from '../../src/ordersShared';
import { makeReadUrl } from '@petapp/common';

describe('ordersShared utilities', () => {
  beforeEach(() => {
    (makeReadUrl as jest.Mock).mockClear();
  });

  it('ensures asset URL presence', () => {
    expect(() => ensureAssetUrl('')).toThrow('missing_asset_url');
    expect(ensureAssetUrl(' https://example.com ')).toBe(' https://example.com ');
  });

  it('resolves images endpoint URLs via SAS', async () => {
    const url = await resolveAssetUrl('https://api.test/api/images?blob=cat.png&container=pets');
    expect(makeReadUrl).toHaveBeenCalledWith('pets', 'cat.png', expect.any(Number));
    expect(url).toBe('https://storage/pets/cat.png');
  });

  it('passes through non-Azure URLs', async () => {
    await expect(resolveAssetUrl('https://example.com/image.png')).resolves.toBe('https://example.com/image.png');
  });

  it('resolves Azure blob URLs', async () => {
    const url = await resolveAssetUrl('https://account.blob.core.windows.net/pets/cat.png');
    expect(makeReadUrl).toHaveBeenCalledWith('pets', 'cat.png', expect.any(Number));
    expect(url).toBe('https://storage/pets/cat.png');
  });

  it('calculates cents safely', () => {
    expect(toCents(1.234)).toBe(123);
    expect(toCents(null)).toBe(0);
    expect(toCents('bad' as any)).toBe(0);
  });
});
