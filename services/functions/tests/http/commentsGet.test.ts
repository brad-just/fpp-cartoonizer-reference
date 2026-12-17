import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

const mockListCommentsByProduct = jest.fn();
jest.mock('../../src/db/comments', () => ({
  listCommentsByProduct: (...args: any[]) => mockListCommentsByProduct(...args),
}));

const mockAuthenticateBearer = jest.fn();

jest.mock('../../src/auth/identity', () => ({
  __esModule: true,
  authenticateBearer: (...args: any[]) => mockAuthenticateBearer(...args),
  assertGuest: jest.requireActual('../../src/auth/identity').assertGuest,
  assertUser: jest.requireActual('../../src/auth/identity').assertUser,
}));

import { encodeCursor } from '../../src/util/cursor';

const loadHandler = async () => {
  jest.resetModules();
  mockApp.http.mockClear();
  await import('../../src/commentsGet');
  const call = mockApp.http.mock.calls[mockApp.http.mock.calls.length - 1];
  const args = Array.isArray(call) ? call[1] : (call as any)?.[1];
  return args?.handler as (req: HttpRequest, ctx: InvocationContext) => Promise<any>;
};

const createRequest = (url: string, auth?: string): HttpRequest =>
  ({
    url,
    method: 'GET',
    headers: new Map(auth ? [['authorization', auth]] : []),
  } as unknown as HttpRequest);

const createContext = () =>
  ({
    error: jest.fn(),
  } as unknown as InvocationContext);

describe('commentsGet handler', () => {
  let handler: (req: HttpRequest, ctx: InvocationContext) => Promise<any>;

  beforeAll(async () => {
    handler = await loadHandler();
  });

  beforeEach(() => {
    mockListCommentsByProduct.mockReset();
    mockAuthenticateBearer.mockReset();
  });

  it('returns 401 when auth is missing', async () => {
    mockAuthenticateBearer.mockResolvedValueOnce(null);
    const res = await handler(
      createRequest('http://localhost/api/comments?productId=prod-1'),
      createContext()
    );
    expect(res.status).toBe(401);
    expect(res.headers?.['Access-Control-Allow-Origin']).toBe('*');
    expect(mockListCommentsByProduct).not.toHaveBeenCalled();
  });

  it('validates productId input', async () => {
    mockAuthenticateBearer.mockResolvedValueOnce({ kind: 'guest' });
    const res = await handler(createRequest('http://localhost/api/comments', 'Bearer test'), createContext());
    expect(res.status).toBe(400);
    expect(mockListCommentsByProduct).not.toHaveBeenCalled();
  });

  it('returns mapped comments with view URLs', async () => {
    mockAuthenticateBearer.mockResolvedValueOnce({ kind: 'guest' });
    mockListCommentsByProduct.mockResolvedValueOnce({
      items: [
        {
          id: 'c1',
          productId: 'prod-1',
          variantId: 'v1',
          name: 'Maya',
          rating: 5,
          comment: 'Love it',
          images: [{ blobName: 'img1.jpg' }],
          spotlight: true,
          status: 'approved',
          createdAt: '2024-01-01T00:00:00.000Z',
          updatedAt: '2024-01-02T00:00:00.000Z',
        },
      ],
      continuationToken: 'next-token',
    });

    const cursor = encodeCursor({ token: 'prev-token' });
    const res = await handler(
      createRequest(`http://localhost/api/comments?productId=prod-1&variantId=v1&limit=5&cursor=${cursor}`, 'Bearer test'),
      createContext()
    );

    expect(mockListCommentsByProduct).toHaveBeenCalledWith('prod-1', 'v1', 5, 'prev-token');
    expect(res.status).toBe(200);
    expect(res.jsonBody.items[0]).toMatchObject({
      id: 'c1',
      name: 'Maya',
      rating: 5,
      productId: 'prod-1',
      variantId: 'v1',
      comment: 'Love it',
      spotlight: true,
      status: 'approved',
    });
    expect(res.jsonBody.items[0].images[0].viewUrl).toBe(
      'http://localhost/api/images?blob=img1.jpg&container=comment-images'
    );
    expect(res.jsonBody.nextCursor).toBe(encodeCursor({ token: 'next-token' }));
  });
});
