import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

const mockListPublishedArticles = jest.fn();
const mockGetPublishedArticleBySlug = jest.fn();
jest.mock('../../src/db/articles', () => ({
  listPublishedArticles: (...args: any[]) => mockListPublishedArticles(...args),
  getPublishedArticleBySlug: (...args: any[]) => mockGetPublishedArticleBySlug(...args),
}));

import { encodeCursor } from '../../src/util/cursor';

const loadHandler = async () => {
  jest.resetModules();
  mockApp.http.mockClear();
  await import('../../src/articlesGet');
  const call = mockApp.http.mock.calls[mockApp.http.mock.calls.length - 1];
  const args = Array.isArray(call) ? call[1] : (call as any)?.[1];
  return args?.handler as (req: HttpRequest, ctx: InvocationContext) => Promise<any>;
};

const createRequest = (url: string): HttpRequest =>
  ({
    url,
    method: 'GET',
    headers: new Map(),
  } as unknown as HttpRequest);

const createContext = () =>
  ({
    error: jest.fn(),
  } as unknown as InvocationContext);

describe('articlesGet handler', () => {
  let handler: (req: HttpRequest, ctx: InvocationContext) => Promise<any>;

  beforeAll(async () => {
    handler = await loadHandler();
  });

  beforeEach(() => {
    mockListPublishedArticles.mockReset();
    mockGetPublishedArticleBySlug.mockReset();
  });

  it('returns published articles with sanitized fields', async () => {
    mockListPublishedArticles.mockResolvedValueOnce({
      items: [
        {
          id: 'a1',
          slug: 'care-tips',
          title: 'Care Tips',
          excerpt: 'Short intro',
          coverImage: 'https://storage.blob.core.windows.net/article-images/cover.jpg',
          tags: [' grooming ', '', 123],
          status: 'published',
          publishedAt: '2024-03-01T00:00:00.000Z',
        },
      ],
      continuationToken: 'next-token',
    });

    const cursor = encodeCursor({ token: 'prev-token' });
    const res = await handler(
      createRequest(`http://localhost/api/articles?limit=5&cursor=${cursor}`),
      createContext()
    );

    expect(mockListPublishedArticles).toHaveBeenCalledWith(5, 'prev-token');
    expect(res.status).toBe(200);
    expect(res.jsonBody.items[0]).toMatchObject({
      id: 'a1',
      slug: 'care-tips',
      title: 'Care Tips',
      excerpt: 'Short intro',
      coverImage: 'http://localhost/api/images?blob=cover.jpg&container=article-images',
      status: 'published',
    });
    expect(res.jsonBody.items[0].tags).toEqual(['grooming']);
    expect(res.jsonBody.items[0].blocks).toBeUndefined();
    expect(res.jsonBody.nextCursor).toBe(encodeCursor({ token: 'next-token' }));
  });

  it('returns a single article with blocks', async () => {
    mockGetPublishedArticleBySlug.mockResolvedValueOnce({
      id: 'a2',
      slug: 'how-to-order',
      title: 'How to Order',
      blocks: [
        { type: 'heading', text: 'Start here', level: 4 },
        { type: 'paragraph', text: 'Step one' },
        { type: 'list', items: [' One ', '', 'Two'] },
        { type: 'image', src: 'https://storage.blob.core.windows.net/article-images/detail.jpg', caption: 'Preview' },
        { type: 'note', text: 'Extra' },
      ],
      status: 'published',
      publishedAt: '2024-03-02T00:00:00.000Z',
    });

    const res = await handler(
      createRequest('http://localhost/api/articles?slug=how-to-order'),
      createContext()
    );

    expect(mockGetPublishedArticleBySlug).toHaveBeenCalledWith('how-to-order');
    expect(res.status).toBe(200);
    expect(res.jsonBody.item).toMatchObject({
      id: 'a2',
      slug: 'how-to-order',
      title: 'How to Order',
      status: 'published',
    });
    expect(res.jsonBody.item.blocks).toEqual([
      { type: 'heading', text: 'Start here', level: 3 },
      { type: 'paragraph', text: 'Step one' },
      { type: 'list', items: ['One', 'Two'] },
      { type: 'image', url: 'http://localhost/api/images?blob=detail.jpg&container=article-images', caption: 'Preview', alt: undefined },
      { type: 'paragraph', text: 'Extra' },
    ]);
  });

  it('returns 404 when the article is missing', async () => {
    mockGetPublishedArticleBySlug.mockResolvedValueOnce(null);
    const res = await handler(createRequest('http://localhost/api/articles?slug=missing'), createContext());
    expect(res.status).toBe(404);
  });

  it('returns 500 when list query fails', async () => {
    mockListPublishedArticles.mockRejectedValueOnce(new Error('db down'));
    const ctx = createContext();
    const res = await handler(createRequest('http://localhost/api/articles'), ctx);
    expect(res.status).toBe(500);
    expect(ctx.error).toHaveBeenCalled();
  });
});
