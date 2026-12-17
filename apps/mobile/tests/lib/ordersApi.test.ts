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
  submitOrder,
  listOrders,
  cancelOrder,
  initiateReturn,
  updateOrderShippingSaved,
  getReturnUploadSas,
  createDraftOrder,
  cancelDraftOrder,
} from '@/lib/ordersApi';

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('ordersApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({ authorization: 'Bearer test' });
  });

  it('submits orders with normalized shipping', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'order-1' }));

    const payload = {
      paymentIntentId: 'pi_123',
      shipping: {
        name: 'Alex',
        address1: '123 Main',
        city: 'Seattle',
        countryCode: 'US',
        zip: '98101',
      },
    };

    await submitOrder(payload);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/orders');
    const body = JSON.parse(String(init?.body));
    expect(body.shipping.saved).toBe(false);
  });

  it('lists orders and unwraps plain arrays', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ id: 'order-1' }]));
    const result = await listOrders();
    expect(result).toEqual({ items: [{ id: 'order-1' }], nextCursor: null });
  });

  it('lists orders with pagination params', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [{ id: 'order-2' }], nextCursor: 'abc' }));
    const result = await listOrders({ limit: 5, cursor: 'abc' });
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.test/orders?limit=5&cursor=abc');
    expect(result).toEqual({ items: [{ id: 'order-2' }], nextCursor: 'abc' });
  });

  it('cancels orders via POST', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await cancelOrder('order-123');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/orders/order-123/cancel');
    expect(init?.method).toBe('POST');
  });

  it('initiates returns with payload', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    const payload = {
      reason: 'damaged',
      items: [{ lineItemId: 'line-1', quantity: 1 }],
    };
    await initiateReturn('order-123', payload);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(payload);
  });

  it('updates order shipping saved flag', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    await updateOrderShippingSaved('order-1', true);
    let [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/orders/order-1/shipping-saved');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ saved: true });

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await updateOrderShippingSaved('order-1', false);
    ;[url, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe('DELETE');
    expect(init?.body).toBeUndefined();
  });

  it('fetches return upload SAS', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ uploadUrl: 'url' }));
    await getReturnUploadSas('blob', 'image/png');
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ blobName: 'blob', contentType: 'image/png' });
  });

  it('creates draft orders with normalized shipping', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ order: { id: 'draft' } }));
    await createDraftOrder({
      shipping: { name: 'Alex', address1: '123 Main', city: 'Seattle', countryCode: 'US', zip: '98101' },
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/checkout/draft');
    const body = JSON.parse(String(init?.body));
    expect(body.shipping.saved).toBe(false);
  });

  it('cancels draft orders with payload', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ cancelledOrderId: 'draft' }));
    await cancelDraftOrder({ orderId: 'order-1' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/checkout/draft/cancel');
    expect(JSON.parse(String(init?.body))).toEqual({ orderId: 'order-1' });
  });

});
