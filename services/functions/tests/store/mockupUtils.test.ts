import { determineMissingVariants } from '../../src/store/mockupUtils';
import type { PetAsset } from '@petapp/common';
import type { ProductDef } from '@petapp/common';

const catalog: ProductDef[] = [
  { id: 'prod-1', name: 'Tee', variants: [{ id: 'v1', label: 'Small', price: 2000 }, { id: 'v2', label: 'Medium', price: 2200 }] },
  { id: 'prod-2', name: 'Poster', variants: [{ id: 'base', label: 'Base', price: 3000 }] },
];

const baseAsset: PetAsset = {
  id: 'asset-1',
  accountId: 'acct-1',
  petId: 'pet-1',
  type: 'cartoon',
  assetUrl: 'https://cdn/image.png',
  createdAt: '2024-04-01T00:00:00.000Z',
  updatedAt: '2024-04-01T00:00:00.000Z',
};

describe('store/mockupUtils determineMissingVariants', () => {
  it('returns all catalog variants when asset has no mockups', () => {
    const missing = determineMissingVariants(baseAsset, catalog);
    expect(missing).toEqual([
      { productId: 'prod-1', variantId: 'v1' },
      { productId: 'prod-1', variantId: 'v2' },
      { productId: 'prod-2', variantId: 'base' },
    ]);
  });

  it('skips completed entries with assets and re-enqueues failed variants', () => {
    const asset: PetAsset = {
      ...baseAsset,
      mockups: {
        'prod-1:v1': {
          key: 'prod-1:v1',
          productId: 'prod-1',
          variantId: 'v1',
          status: 'complete',
          imageUrls: ['https://cdn/mockup1.png'],
        },
        'prod-1:v2': {
          key: 'prod-1:v2',
          productId: 'prod-1',
          variantId: 'v2',
          status: 'failed',
        },
        'prod-2:base': {
          key: 'prod-2:base',
          productId: 'prod-2',
          variantId: 'base',
          status: 'complete',
          imageBlobNames: ['mockup2.png'],
        },
      },
    };

    const missing = determineMissingVariants(asset, catalog);

    expect(missing).toEqual([
      { productId: 'prod-1', variantId: 'v2' },
    ]);
  });

  it('re-enqueues complete variants that have no images (data integrity issue)', () => {
    const asset: PetAsset = {
      ...baseAsset,
      mockups: {
        'prod-1:v1': {
          key: 'prod-1:v1',
          productId: 'prod-1',
          variantId: 'v1',
          status: 'complete',
          imageUrls: ['https://cdn/mockup1.png'],
        },
        'prod-2:base': {
          key: 'prod-2:base',
          productId: 'prod-2',
          variantId: 'base',
          status: 'complete',
          imageUrls: [],
          imageBlobNames: [],
        },
      },
    };

    const missing = determineMissingVariants(asset, catalog);

    // prod-1:v2 is missing entirely, prod-2:base is complete but has no images
    expect(missing).toEqual([
      { productId: 'prod-1', variantId: 'v2' },
      { productId: 'prod-2', variantId: 'base' },
    ]);
  });
});
