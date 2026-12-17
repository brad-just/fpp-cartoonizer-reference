import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

const mockRequireAccountId = jest.fn(async () => 'acct_1');
class MockAccountResolutionError extends Error {}

jest.mock('../../src/http/withAuth', () => ({
  requireIdentity: (handler: any) => handler,
}));

jest.mock('../../src/util/headers', () => ({
  requireAccountId: mockRequireAccountId,
  AccountResolutionError: MockAccountResolutionError,
}));

const mockGetBusinessSettings: jest.MockedFunction<() => Promise<any>> = jest.fn(async () => ({
  returnAddress: { email: 'support@example.com' },
}));

jest.mock('../../src/db/settings', () => ({
  getBusinessSettings: mockGetBusinessSettings,
}));

const loadHandler = async () => {
  jest.resetModules();
  mockApp.http.mockClear();
  await import('../../src/settingsSupportGet');
  const calls = mockApp.http.mock.calls;
  const callArgs = calls[calls.length - 1] ?? [];
  const handler = (Array.isArray(callArgs) ? callArgs[1]?.handler : callArgs?.handler) as
    | ((req: HttpRequest, ctx: InvocationContext, identity: any) => Promise<any>)
    | undefined;
  return handler as (req: HttpRequest, ctx: InvocationContext, identity: any) => Promise<any>;
};

const createRequest = (): HttpRequest =>
  ({
    headers: new Map(),
  } as unknown as HttpRequest);

const createContext = () =>
  ({
    error: jest.fn(),
  } as unknown as InvocationContext);

let handler: (req: HttpRequest, ctx: InvocationContext, identity: any) => Promise<any>;

describe('settingsSupportGet handler', () => {
  beforeAll(async () => {
    handler = await loadHandler();
  });

  beforeEach(() => {
    mockRequireAccountId.mockReset().mockResolvedValue('acct_1');
    mockGetBusinessSettings.mockReset().mockResolvedValue({
      returnAddress: { email: 'support@example.com' },
    });
  });

  it('returns support email when configured', async () => {
    mockGetBusinessSettings.mockResolvedValueOnce({
      returnAddress: { email: 'help@example.com ' },
    });

    const res = await handler(createRequest(), createContext(), {} as any);
    expect(res).toMatchObject({ status: 200, jsonBody: { supportEmail: 'help@example.com' } });
    expect(mockRequireAccountId).toHaveBeenCalledTimes(1);
  });

  it('returns null when settings are missing', async () => {
    mockGetBusinessSettings.mockResolvedValueOnce({});
    const res = await handler(createRequest(), createContext(), {} as any);
    expect(res).toMatchObject({ status: 200, jsonBody: { supportEmail: null } });
  });

  it('returns 401 when account cannot be resolved', async () => {
    const err = new MockAccountResolutionError('no account');
    mockRequireAccountId.mockRejectedValueOnce(err);
    const ctx = createContext();
    const res = await handler(createRequest(), ctx, {} as any);
    expect(res).toMatchObject({ status: 401, jsonBody: { error: 'unauthorized' } });
    expect(ctx.error).not.toHaveBeenCalled();
  });

  it('logs and returns 500 when account lookup fails unexpectedly', async () => {
    const err = new Error('boom');
    mockRequireAccountId.mockRejectedValueOnce(err);
    const ctx = createContext();
    const res = await handler(createRequest(), ctx, {} as any);
    expect(res).toMatchObject({ status: 500, jsonBody: { error: 'server_error' } });
    expect(ctx.error).toHaveBeenCalledWith('[settingsSupport] account resolve failed', err);
  });

  it('logs and returns 500 when settings lookup fails', async () => {
    const err = new Error('db down');
    mockGetBusinessSettings.mockRejectedValueOnce(err);
    const ctx = createContext();
    const res = await handler(createRequest(), ctx, {} as any);
    expect(res).toMatchObject({ status: 500, jsonBody: { error: 'server_error' } });
    expect(ctx.error).toHaveBeenCalledWith('[settingsSupport] load failed', 'db down');
  });
});
