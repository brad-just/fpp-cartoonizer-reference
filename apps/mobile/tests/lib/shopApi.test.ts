const fetchMock = (global as any).__fetchMock as jest.Mock;

const mockBuildAuthHeaders = jest.fn();

jest.mock('@/lib/session', () => ({
  __esModule: true,
  buildAuthHeaders: jest.fn((...args: any[]) => mockBuildAuthHeaders(...args)),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import {
  fetchCatalog,
  createMockupBatch,
  createPaymentIntent,
  fetchStoreAssetMockups,
  fetchStorePetMockups,
  fetchStoreGlobalMockups,
  requestStoreMockups,
  getMockupBatch,
  fetchMockupsForAsset,
} from '@/lib/shopApi';

const originalDev = (global as any).__DEV__;

beforeAll(() => {
  (global as any).__DEV__ = false;
});

afterAll(() => {
  (global as any).__DEV__ = originalDev;
});

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('shopApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({ authorization: 'Bearer test' });
  });

  it('normalizes catalog prices to dollars', async () => {
    const payload = {
      products: [
        {
          id: 'p1',
          name: 'Tee',
          description: 'desc',
          variants: [
            { id: 'v1', label: 'S', price: 1500 },
            { id: 'v2', label: 'M', price: 1800 },
          ],
        },
      ],
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(payload));

    const items = await fetchCatalog();
    expect(items[0].variants[0].price).toBe(15);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/shop/catalog',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('throws when catalog data is unavailable', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(fetchCatalog()).rejects.toThrow('catalog_unavailable');
  });

  it('validates createMockupBatch inputs', async () => {
    await expect(createMockupBatch('', [])).rejects.toThrow('cartoonAssetId required');
    await expect(createMockupBatch('asset', [])).rejects.toThrow('products required');
  });

  it('creates mockup batches with payload', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ batch: { batchId: 'b1' } }));
    await createMockupBatch('asset', [{ productId: 'p1', variantId: 'v1' }], { pushToken: 'expo' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/mockups');
    const body = JSON.parse(String(init?.body));
    expect(body.pushToken).toBe('expo');
  });

  it('creates payment intents with optional payload', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ clientSecret: 'secret' }));
    await createPaymentIntent({ paymentIntentId: 'pi_123', customerEmail: 'test@example.com' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/checkout/payment-intent');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      paymentIntentId: 'pi_123',
      customerEmail: 'test@example.com',
    });
  });

  it('fetches store asset mockups with headers', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ assets: [] }));
    await fetchStoreAssetMockups('asset-1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/store/assets/asset-1');
    expect(init?.method).toBe('GET');
  });

  it('fetches store pet mockups with params', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ assets: [] }));
    await fetchStorePetMockups('pet-1', { limit: 5, cursor: 'next' });
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/store/pets/pet-1/mockups?limit=5&cursor=next');
  });

  it('fetches global mockups with params', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ assets: [] }));
    await fetchStoreGlobalMockups({ cursor: 'abc' });
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/store/mockups?cursor=abc');
  });

  it('requests store mockups only when asset ids exist', async () => {
    const empty = await requestStoreMockups([]);
    expect(empty).toEqual({ results: [] });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(jsonResponse({ results: [] }));
    await requestStoreMockups(['asset-1']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/store/mockups/queue');
    expect(JSON.parse(String(init?.body))).toEqual({ assetIds: ['asset-1'] });
  });

  it('fetches mockup batch details', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ batch: { batchId: 'b1' } }));
    await getMockupBatch('batch-1');
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/mockups/batch-1');
  });

  it('fetches mockups for asset handling 404', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
    const result = await fetchMockupsForAsset('asset-123');
    expect(result).toBeNull();
  });
});
