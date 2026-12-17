import type { CatalogDoc } from '../../src/db/catalog';

const sampleDoc: CatalogDoc = {
  id: 'default',
  currency: 'USD',
  updatedAt: 'now',
  products: [
    {
      id: 'prod-1',
      name: 'Tee',
      variants: [
        { id: 'v1', label: 'Small', price: 2000 },
        { id: 'v2', label: 'Medium', price: 2200 },
      ],
    },
  ],
};

async function setupCatalog(resource: CatalogDoc | null = sampleDoc, opts?: { error?: any }) {
  jest.resetModules();
  const readMock = opts?.error
    ? jest.fn().mockRejectedValue(opts.error)
    : jest.fn().mockResolvedValue({ resource });
  const itemMock = jest.fn(() => ({ read: readMock }));
  const containerMock = { item: itemMock };
  const getCosmosMock = jest.fn().mockResolvedValue({
    database: {
      container: jest.fn(() => containerMock),
    },
  });
  jest.doMock('../../src/db/cosmos', () => ({
    getCosmos: getCosmosMock,
  }));
  const mod = await import('../../src/db/catalog');
  return { mod, getCosmosMock, itemMock, readMock };
}

describe('db/catalog', () => {
  afterEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  it('loads products once and caches subsequent reads', async () => {
    const { mod, readMock } = await setupCatalog(sampleDoc);

    const first = await mod.getCatalog();
    const second = await mod.getCatalog();

    expect(first).toHaveLength(1);
    expect(second).toBe(first);
    expect(readMock).toHaveBeenCalledTimes(1);
  });

  it('refreshCatalogCache refetches data when forced', async () => {
    const updatedDoc: CatalogDoc = {
      ...sampleDoc,
      products: [{ id: 'prod-2', name: 'Poster', variants: [{ id: 'base', label: 'Base', price: 3000 }] }],
    };
    const { mod, readMock } = await setupCatalog(sampleDoc);
    readMock.mockResolvedValueOnce({ resource: sampleDoc }).mockResolvedValueOnce({ resource: updatedDoc });

    const initial = await mod.getCatalog();
    await mod.refreshCatalogCache(true);
  const refreshed = await mod.getCatalog();

  expect(initial[0].id).toBe('prod-1');
  expect(refreshed[0].id).toBe('prod-2');
  expect(readMock).toHaveBeenCalledTimes(2);
  });

  it('findProductVariant returns matching variant details', async () => {
    const { mod } = await setupCatalog(sampleDoc);

    const match = await mod.findProductVariant('prod-1', 'v2');
    const missing = await mod.findProductVariant('prod-1', 'missing');

    expect(match?.product.id).toBe('prod-1');
    expect(match?.variant.id).toBe('v2');
    expect(missing).toBeNull();
  });

  it('handles cosmos failures by returning an empty catalog', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { mod } = await setupCatalog(null, { error: new Error('boom') });

    const products = await mod.getCatalog();

    expect(products).toEqual([]);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
