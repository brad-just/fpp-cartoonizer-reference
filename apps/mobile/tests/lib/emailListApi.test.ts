const fetchMock = (global as any).__fetchMock as jest.Mock;

const mockBuildAuthHeaders = jest.fn();

jest.mock('@/lib/session', () => ({
  __esModule: true,
  buildAuthHeaders: jest.fn((...args: any[]) => mockBuildAuthHeaders(...args)),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import { subscribeToEmailList } from '@/lib/emailListApi';

const okResponse = (init?: ResponseInit) =>
  new Response('', { status: 200, headers: { 'content-type': 'application/json' }, ...init });

describe('emailListApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({ authorization: 'Bearer test' });
  });

  it('posts email with auth headers', async () => {
    fetchMock.mockResolvedValueOnce(okResponse());

    await subscribeToEmailList('user@example.com', 'web-landing');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/email-list',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ authorization: 'Bearer test', 'content-type': 'application/json' }),
      })
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toEqual({ email: 'user@example.com', source: 'web-landing' });
  });

  it('throws when the request fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('bad', { status: 500 }));
    await expect(subscribeToEmailList('user@example.com')).rejects.toThrow('bad');
  });
});
