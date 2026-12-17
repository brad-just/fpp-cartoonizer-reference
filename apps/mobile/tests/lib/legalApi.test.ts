const fetchMock = (global as any).__fetchMock as jest.Mock;

const mockBuildAuthHeaders = jest.fn();

jest.mock('@/lib/session', () => ({
  __esModule: true,
  buildAuthHeaders: jest.fn((...args: any[]) => mockBuildAuthHeaders(...args)),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import { fetchLegalDocuments, acceptLegalDocuments } from '@/lib/legalApi';

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('legalApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    mockBuildAuthHeaders.mockReset().mockResolvedValue({ authorization: 'Bearer test' });
  });

  it('fetches and normalizes legal documents', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        documents: [
          {
            id: 'terms-of-use',
            title: 'Terms',
            version: 'v1',
            captureScreenId: 'screen',
            acknowledgementText: 'Agree',
            previewBullets: ['A', 'B'],
            descriptionBlocks: [{ type: 'paragraph', text: 'details' }],
            acceptance: {
              account: { version: 'v0', acceptedAt: '2024-01-01T00:00:00.000Z' },
            },
          },
        ],
      })
    );

    const res = await fetchLegalDocuments();

    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/legal/content',
      expect.objectContaining({ method: 'GET' })
    );
    expect(res.documents[0]).toMatchObject({
      id: 'terms-of-use',
      title: 'Terms',
      version: 'v1',
      acceptance: { account: { version: 'v0' } },
    });
  });

  it('throws when legal content response is not ok', async () => {
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 500 }));
    await expect(fetchLegalDocuments()).rejects.toThrow('nope');
  });

  it('posts acceptance payloads and normalizes response', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        documents: [],
      })
    );
    await acceptLegalDocuments([{ id: 'terms-of-use', captureScreenId: 'screen' }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/legal/accept');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      documents: [{ id: 'terms-of-use', captureScreenId: 'screen' }],
      source: 'mobile-app',
    });
  });

  it('throws when acceptance fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('bad', { status: 400 }));
    await expect(acceptLegalDocuments([{ id: 'terms-of-use' }])).rejects.toThrow('bad');
  });
});
