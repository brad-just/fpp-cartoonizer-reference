const fetchMock = (global as any).__fetchMock as jest.Mock;

const mockBuildAuthHeaders = jest.fn();

jest.mock('@/lib/session', () => ({
  __esModule: true,
  buildAuthHeaders: jest.fn((...args: any[]) => mockBuildAuthHeaders(...args)),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import { fetchSupportContact } from '@/lib/settingsApi';

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('settingsApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({ authorization: 'Bearer test' });
  });

  it('fetches and normalizes support email', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ supportEmail: 'help@example.com ' }));
    const result = await fetchSupportContact();
    expect(result).toEqual({ supportEmail: 'help@example.com' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/settings/support',
      expect.objectContaining({
        method: 'GET',
      })
    );
  });

  it('returns null when support email is not configured', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    const result = await fetchSupportContact();
    expect(result).toEqual({ supportEmail: null });
  });

  it('throws when the request fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }));
    await expect(fetchSupportContact()).rejects.toThrow('boom');
  });
});
