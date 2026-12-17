import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

const mockRequireAccountId = jest.fn(async () => 'acct_1');
const mockCoalesceAccountId = jest.fn(async () => 'acct_1');
class MockAccountResolutionError extends Error {}

jest.mock('../../src/util/headers', () => ({
  requireAccountId: mockRequireAccountId,
  coalesceAccountId: mockCoalesceAccountId,
  AccountResolutionError: MockAccountResolutionError,
}));

const mockResolveGuestIdentity = jest.fn(async () => ({ sessionId: 'sess_1', accountId: 'acct_1', kind: 'guest' }));
const mockResolveUserIdentity = jest.fn(async () => ({ userId: 'user_1', accountId: 'acct_1', kind: 'user' }));
const mockExtractClientMeta = jest.fn(() => ({ ip: '203.0.113.1', userAgent: 'jest' }));

jest.mock('../../src/legal/context', () => ({
  resolveGuestIdentity: mockResolveGuestIdentity,
  resolveUserIdentity: mockResolveUserIdentity,
  extractClientMeta: mockExtractClientMeta,
}));

const mockGetSession = jest.fn(async () => ({
  cookies: {
    acceptedAt: '2024-01-01T00:00:00.000Z',
    categories: { essential: true, marketing: true, analytics: true },
  },
}));
const mockSetSessionCookies = jest.fn(async () => ({}));
jest.mock('../../src/db/sessions', () => ({
  getSession: mockGetSession,
  setSessionCookiesAcceptance: mockSetSessionCookies,
  __esModule: true,
}));

const mockGetAccountLegal = jest.fn(async () => ({
  cookies: {
    acceptedAt: '2024-02-02T00:00:00.000Z',
    categories: { essential: true, marketing: false, analytics: false },
  },
}));
const mockSetAccountCookies = jest.fn(async () => ({}));
jest.mock('../../src/db/accountLegal', () => ({
  getAccountLegal: mockGetAccountLegal,
  setAccountCookiesAcceptance: mockSetAccountCookies,
}));

const mockGetCookiesDocument = jest.fn(async () => ({
  id: 'cookies-notice',
  title: 'Cookies & essential storage',
  version: 'v1',
  updatedAt: '2024-01-01T00:00:00.000Z',
  captureScreenId: 'cookies-banner',
  acknowledgementText: 'Accept essential cookies',
  descriptionBlocks: [{ type: 'paragraph', text: 'Essential cookies only.' }],
  previewBullets: ['Required for auth'],
}));
jest.mock('../../src/db/legalDocuments', () => ({
  getCookiesDocument: mockGetCookiesDocument,
}));

const loadHandler = async (path: string) => {
  jest.resetModules();
  mockApp.http.mockClear();
  await import(path);
  const call = mockApp.http.mock.calls[mockApp.http.mock.calls.length - 1];
  const args = Array.isArray(call) ? call[1] : (call as any)?.[1];
  return args?.handler as (req: HttpRequest, ctx: InvocationContext) => Promise<any>;
};

const createContext = () =>
  ({
    error: jest.fn(),
  } as unknown as InvocationContext);

const createRequest = (overrides?: Partial<HttpRequest>): HttpRequest =>
  ({
    headers: new Map(),
    url: 'http://localhost/api/session/cookies',
    method: 'GET',
    json: async () => ({}),
    ...overrides,
  } as unknown as HttpRequest);

describe('cookies endpoints', () => {
  describe('status', () => {
    let handler: (req: HttpRequest, ctx: InvocationContext) => Promise<any>;

    beforeAll(async () => {
      handler = await loadHandler('../../src/cookiesStatusGet');
    });

    beforeEach(() => {
      mockRequireAccountId.mockResolvedValue('acct_1');
      mockCoalesceAccountId.mockResolvedValue('acct_1');
      mockResolveGuestIdentity.mockResolvedValue({ sessionId: 'sess_1', accountId: 'acct_1', kind: 'guest' });
      mockGetSession.mockResolvedValue({
        cookies: { acceptedAt: '2024-03-03T00:00:00.000Z', categories: { essential: true, marketing: true, analytics: true } },
      });
      mockGetAccountLegal.mockResolvedValue({
        cookies: { acceptedAt: '2024-04-04T00:00:00.000Z', categories: { essential: true, marketing: false, analytics: true } },
      });
    });

    it('returns acceptance and document payload', async () => {
      const res = await handler(createRequest(), createContext());
      expect(res.status).toBe(200);
      expect(res.jsonBody.acceptedAt).toBe('2024-04-04T00:00:00.000Z'); // account wins
      expect(res.jsonBody.categories).toMatchObject({ essential: true, marketing: false, analytics: true });
      expect(res.jsonBody.document).toMatchObject({
        id: 'cookies-notice',
        title: 'Cookies & essential storage',
        version: 'v1',
      });
      expect(mockGetCookiesDocument).toHaveBeenCalled();
    });

    it('returns account acceptance when session missing', async () => {
      mockResolveGuestIdentity.mockResolvedValue(null as any);
      const res = await handler(createRequest(), createContext());
      expect(res.status).toBe(200);
      expect(res.jsonBody.acceptedAt).toBe('2024-04-04T00:00:00.000Z');
      expect(res.jsonBody.categories).toMatchObject({ essential: true, marketing: false, analytics: true });
    });
  });

  describe('accept', () => {
    let handler: (req: HttpRequest, ctx: InvocationContext) => Promise<any>;

    beforeAll(async () => {
      handler = await loadHandler('../../src/cookiesAcceptPost');
    });

    beforeEach(() => {
      mockSetSessionCookies.mockResolvedValue({});
      mockSetAccountCookies.mockResolvedValue({});
      mockRequireAccountId.mockResolvedValue('acct_1');
      mockResolveGuestIdentity.mockResolvedValue({ sessionId: 'sess_1', accountId: 'acct_1', kind: 'guest' });
      mockResolveUserIdentity.mockResolvedValue({ userId: 'user_1', kind: 'user', accountId: 'acct_1' });
    });

    it('records acceptance and returns metadata', async () => {
      const res = await handler(
        createRequest({
          method: 'POST',
          json: async () => ({ categories: { marketing: true, analytics: false } }),
        }),
        createContext()
      );
      expect(res.status).toBe(200);
      expect(res.jsonBody).toMatchObject({
        acceptedAt: expect.any(String),
        version: 'v1',
        noticeId: 'cookies-notice',
        categories: { essential: true, marketing: true, analytics: false },
      });
      expect(mockSetSessionCookies).toHaveBeenCalledWith(
        'acct_1',
        'sess_1',
        expect.objectContaining({
          noticeId: 'cookies-notice',
          version: 'v1',
          source: 'cookies-banner-web',
          contentHash: expect.any(String),
          categories: { essential: true, marketing: true, analytics: false },
        })
      );
      expect(mockSetAccountCookies).toHaveBeenCalled();
    });

    it('records acceptance even when session missing', async () => {
      mockResolveGuestIdentity.mockResolvedValue(null as any);
      const res = await handler(createRequest({ method: 'POST' }), createContext());
      expect(res.status).toBe(200);
      expect(res.jsonBody.sessionStatus).toBe('not_available');
      expect(mockSetSessionCookies).not.toHaveBeenCalled();
      expect(mockSetAccountCookies).toHaveBeenCalled();
    });
  });
});
