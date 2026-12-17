const fetchMock = (global as any).__fetchMock as jest.Mock;

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import { listArticles, getArticle } from '@/lib/articlesApi';

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

describe('articlesApi', () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it('fetches article list with query params', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [{ id: 'a1' }], nextCursor: 'next' }));

    const res = await listArticles({ limit: 2, cursor: 'abc' });

    expect(res.items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/articles?limit=2&cursor=abc',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('fetches a single article by slug', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ item: { id: 'a1', slug: 'care-tips' } }));

    const res = await getArticle('care-tips');

    expect(res).toMatchObject({ id: 'a1', slug: 'care-tips' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/articles?slug=care-tips',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('returns null when the article is missing', async () => {
    fetchMock.mockResolvedValueOnce(new Response('not found', { status: 404 }));

    const res = await getArticle('missing');

    expect(res).toBeNull();
  });

  it('throws when article request fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('bad', { status: 500 }));

    await expect(getArticle('oops')).rejects.toThrow('bad');
  });

  it('throws when slug is empty', async () => {
    await expect(getArticle('')).rejects.toThrow('slug is required');
  });
});
