import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

const mockRequireAccountId = jest.fn(async () => 'acct_1');
class MockAccountResolutionError extends Error {}

jest.mock('../../src/util/headers', () => ({
  requireAccountId: mockRequireAccountId,
  AccountResolutionError: MockAccountResolutionError,
}));

const mockUpsertEmailToList = jest.fn(async () => ({}));

jest.mock('../../src/db/emailList', () => ({
  upsertEmailToList: mockUpsertEmailToList,
}));

const loadHandler = async () => {
  jest.resetModules();
  mockApp.http.mockClear();
  await import('../../src/emailListPost');
  const call = mockApp.http.mock.calls[mockApp.http.mock.calls.length - 1];
  const args = Array.isArray(call) ? call[1] : (call as any)?.[1];
  return args?.handler as (req: HttpRequest, ctx: InvocationContext) => Promise<any>;
};

const createRequest = (body: any): HttpRequest =>
  ({
    json: jest.fn(async () => body),
    headers: new Map(),
    url: 'http://localhost/api/email-list',
  } as unknown as HttpRequest);

const createContext = () =>
  ({
    error: jest.fn(),
  } as unknown as InvocationContext);

describe('emailListPost handler', () => {
  let handler: (req: HttpRequest, ctx: InvocationContext) => Promise<any>;

  beforeAll(async () => {
    handler = await loadHandler();
  });

  beforeEach(() => {
    mockRequireAccountId.mockReset().mockResolvedValue('acct_1');
    mockUpsertEmailToList.mockReset().mockResolvedValue({});
  });

  it('saves a valid email with account and source', async () => {
    const res = await handler(createRequest({ email: 'user@example.com', source: 'web' }), createContext());

    expect(res).toMatchObject({ status: 200, jsonBody: { ok: true } });
    expect(mockRequireAccountId).toHaveBeenCalledTimes(1);
    expect(mockUpsertEmailToList).toHaveBeenCalledWith('user@example.com', 'web', 'acct_1');
  });

  it('returns 400 for invalid email', async () => {
    const res = await handler(createRequest({ email: 'invalid' }), createContext());

    expect(res?.status).toBe(400);
    expect(mockUpsertEmailToList).not.toHaveBeenCalled();
  });

  it('returns 401 when account resolution fails', async () => {
    mockRequireAccountId.mockRejectedValueOnce(new MockAccountResolutionError('missing'));
    const res = await handler(createRequest({ email: 'user@example.com' }), createContext());
    expect(res?.status).toBe(401);
  });

  it('returns 500 on unexpected errors', async () => {
    const ctx = createContext();
    mockUpsertEmailToList.mockRejectedValueOnce(new Error('db down'));

    const res = await handler(createRequest({ email: 'user@example.com' }), ctx);
    expect(res?.status).toBe(500);
    expect(ctx.error).toHaveBeenCalled();
  });
});
