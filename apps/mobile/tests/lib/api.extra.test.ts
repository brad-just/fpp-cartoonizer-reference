const fetchMock = (global as any).__fetchMock as jest.Mock;

const mockBuildAuthHeaders = jest.fn().mockResolvedValue({});
const mockClearUserAuthTokens = jest.fn().mockResolvedValue(undefined);
const mockGuestClear = jest.fn().mockResolvedValue(undefined);

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

jest.mock('@/lib/session', () => ({
  __esModule: true,
  buildAuthHeaders: jest.fn((...args: any[]) => mockBuildAuthHeaders(...args)),
  clearUserAuthTokens: jest.fn((...args: any[]) => mockClearUserAuthTokens(...args)),
  GuestTokens: {
    clear: jest.fn((...args: any[]) => mockGuestClear(...args)),
  },
}));

import {
  req,
  getUploadSas,
  createCartoonizeJob,
  getGallery,
  deleteGalleryAssets,
  getJob,
} from '@/lib/api.extra';

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('req', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({
      authorization: 'Bearer user',
      'x-guest-authorization': 'Bearer guest',
    });
    mockClearUserAuthTokens.mockReset().mockResolvedValue(undefined);
    mockGuestClear.mockReset().mockResolvedValue(undefined);
  });

  it('attaches auth headers and defaults content-type for JSON bodies', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

    const body = JSON.stringify({ name: 'Fido' });
    const res = await req('/pets', { method: 'POST', body });
    expect(res).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, any];
    expect(url).toBe('http://api.test/pets');
    const headers = init.headers as Headers;
    expect(headers.get('authorization')).toBe('Bearer user');
    expect(headers.get('x-guest-authorization')).toBe('Bearer guest');
    expect(headers.get('content-type')).toBe('application/json');
  });

  it('retries once on 401 by clearing guest + user auth', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('nope', { status: 401 }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await req('/pets', { method: 'GET' });
    expect(result).toEqual({ ok: true });
    expect(mockClearUserAuthTokens).toHaveBeenCalledWith('unauthorized');
    expect(mockGuestClear).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('propagates HTTP errors with response text', async () => {
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500, statusText: 'oops' }));

    await expect(req('/pets', { method: 'GET' })).rejects.toThrow('HTTP 500 for http://api.test/pets: boom');
  });

  it('skips auth header building when guestAuth=false', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    const init = { method: 'GET', guestAuth: false as const };
    await req('/pets', init);
    expect(mockBuildAuthHeaders).not.toHaveBeenCalled();
  });
});

describe('helpers built on req', () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(jsonResponse({ ok: true }));
  });

  it('requests upload SAS with payload', async () => {
    await getUploadSas('image/png', 1234);
    const [, init] = fetchMock.mock.calls[0];
    expect(init).toMatchObject({
      method: 'POST',
    });
    const parsed = JSON.parse(String(init?.body));
    expect(parsed).toEqual({ contentType: 'image/png', sizeBytes: 1234 });
  });

  it('creates cartoonize jobs with optional prompt data', async () => {
    await createCartoonizeJob('pet-1', 'source.png', 'comic', 'Fido', {
      basePrompt: 'base',
      userPrompt: 'user',
      species: 'Dog',
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/pets/pet-1/assets/cartoonize');
    const payload = JSON.parse(String(init?.body));
    expect(payload).toEqual({
      sourceBlobName: 'source.png',
      style: 'comic',
      petName: 'Fido',
      basePrompt: 'base',
      userPrompt: 'user',
      species: 'Dog',
    });
  });

  it('builds gallery URLs with params', async () => {
    await getGallery({ petId: 'pet-1', cursor: 'next', limit: 10 });
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/gallery/pet-1?cursor=next&limit=10');
  });

  it('fetches jobs via getJob', async () => {
    await getJob('job-123');
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/jobs/job-123');
  });

  it('validates deleteGalleryAssets input', async () => {
    await expect(deleteGalleryAssets([])).rejects.toThrow('ids[] required');
  });

  it('propagates deleteGalleryAssets body', async () => {
    await deleteGalleryAssets(['a', 'b']);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({ ids: ['a', 'b'] });
  });
});
