const fetchMock = (global as any).__fetchMock as jest.Mock;

const mockBuildAuthHeaders = jest.fn();

jest.mock('@/lib/session', () => ({
  __esModule: true,
  buildAuthHeaders: jest.fn((...args: any[]) => mockBuildAuthHeaders(...args)),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import { getCart, addCartItem, setQty, removeItem } from '@/lib/shopApi';

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('cart helpers', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({ authorization: 'Bearer test' });
  });

  it('fetches cart contents', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'cart-1' }));
    await getCart();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/cart');
    expect(init?.method).toBeUndefined();
  });

  it('adds cart items with payload', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'cart-1' }));
    await addCartItem({ productId: 'p1', variant: 'v1', assetUrl: 'url', metadata: { note: 'hi' } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/cart/items');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      productId: 'p1',
      variant: 'v1',
      assetUrl: 'url',
      metadata: { note: 'hi' },
      qty: undefined,
    });
  });

  it('updates quantity for cart item', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'cart-1' }));
    await setQty('item-1', 3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/cart/items/item-1');
    expect(init?.method).toBe('PATCH');
    expect(JSON.parse(String(init?.body))).toEqual({ qty: 3 });
  });

  it('removes cart item', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'cart-1' }));
    await removeItem('item-1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/cart/items/item-1');
    expect(init?.method).toBe('DELETE');
  });
});
