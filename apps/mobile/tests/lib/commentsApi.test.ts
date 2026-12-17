const fetchMock = (global as any).__fetchMock as jest.Mock;

const mockBuildAuthHeaders = jest.fn();

jest.mock('@/lib/session', () => ({
  __esModule: true,
  buildAuthHeaders: jest.fn((...args: any[]) => mockBuildAuthHeaders(...args)),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import { listProductComments, listSpotlightComments, listAllComments } from '@/lib/commentsApi';

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('commentsApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({ authorization: 'Bearer test' });
  });

  it('fetches product comments with auth headers and query params', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [{ id: 'c1' }], nextCursor: 'next' }));

    const res = await listProductComments('prod-1', { variantId: 'v1', limit: 5, cursor: 'abc' });

    expect(res.items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/comments?productId=prod-1&variantId=v1&limit=5&cursor=abc',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ authorization: 'Bearer test' }),
      })
    );
    expect(mockBuildAuthHeaders).toHaveBeenCalledTimes(1);
  });

  it('throws when product comments request fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('bad', { status: 500 }));

    await expect(listProductComments('prod-1')).rejects.toThrow('bad');
  });

  it('fetches spotlight comments without auth headers', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));

    await listSpotlightComments({ limit: 3 });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/comments/spotlights?limit=3',
      expect.objectContaining({ method: 'GET' })
    );
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toBeUndefined();
    expect(mockBuildAuthHeaders).not.toHaveBeenCalled();
  });

  it('fetches all comments without auth headers', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [{ id: 'c2' }], nextCursor: 'next' }));

    const res = await listAllComments({ limit: 4, cursor: 'next' });

    expect(res.items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/comments/all?limit=4&cursor=next',
      expect.objectContaining({ method: 'GET' })
    );
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toBeUndefined();
    expect(mockBuildAuthHeaders).not.toHaveBeenCalled();
  });

  it('throws when all comments request fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('bad', { status: 500 }));

    await expect(listAllComments()).rejects.toThrow('bad');
  });
});
