import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

const mockListSpotlightComments = jest.fn();
jest.mock('../../src/db/comments', () => ({
  listSpotlightComments: (...args: any[]) => mockListSpotlightComments(...args),
}));

import { encodeCursor } from '../../src/util/cursor';

const loadHandler = async () => {
  jest.resetModules();
  mockApp.http.mockClear();
  await import('../../src/commentsSpotlightsGet');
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

describe('commentsSpotlightsGet handler', () => {
  let handler: (req: HttpRequest, ctx: InvocationContext) => Promise<any>;

  beforeAll(async () => {
    handler = await loadHandler();
  });

  beforeEach(() => {
    mockListSpotlightComments.mockReset();
  });

  it('returns spotlight comments with view URLs', async () => {
    mockListSpotlightComments.mockResolvedValueOnce({
      items: [
        {
          id: 'c1',
          productId: 'prod-1',
          name: 'Avery',
          rating: 4,
          comment: 'Great quality',
          images: [{ blobName: 'spot.jpg', container: 'comment-images' }],
          spotlight: true,
          status: 'approved',
          createdAt: '2024-02-01T00:00:00.000Z',
          updatedAt: '2024-02-02T00:00:00.000Z',
        },
      ],
      continuationToken: 'next-token',
    });

    const cursor = encodeCursor({ token: 'prev-token' });
    const res = await handler(
      createRequest(`http://localhost/api/comments/spotlights?limit=3&cursor=${cursor}`),
      createContext()
    );

    expect(mockListSpotlightComments).toHaveBeenCalledWith(3, 'prev-token');
    expect(res.status).toBe(200);
    expect(res.jsonBody.items[0]).toMatchObject({
      id: 'c1',
      name: 'Avery',
      rating: 4,
      comment: 'Great quality',
      spotlight: true,
      status: 'approved',
    });
    expect(res.jsonBody.items[0].images[0].viewUrl).toBe(
      'http://localhost/api/images?blob=spot.jpg&container=comment-images'
    );
    expect(res.jsonBody.nextCursor).toBe(encodeCursor({ token: 'next-token' }));
  });

  it('returns 500 when the query fails', async () => {
    mockListSpotlightComments.mockRejectedValueOnce(new Error('db down'));
    const ctx = createContext();
    const res = await handler(createRequest('http://localhost/api/comments/spotlights'), ctx);
    expect(res.status).toBe(500);
    expect(ctx.error).toHaveBeenCalled();
  });
});
