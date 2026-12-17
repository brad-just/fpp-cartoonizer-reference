import type { HttpRequest } from '@azure/functions';

jest.mock('../../src/auth/identity', () => ({
  authenticateBearer: jest.fn(),
}));

jest.mock('../../src/db/accounts', () => ({
  listAccountsForUser: jest.fn(),
}));

const { authenticateBearer } = jest.requireMock('../../src/auth/identity') as {
  authenticateBearer: jest.Mock;
};
const { listAccountsForUser } = jest.requireMock('../../src/db/accounts') as {
  listAccountsForUser: jest.Mock;
};

const buildRequest = (url = 'https://example.com/api'): HttpRequest => ({
  url,
  headers: new Map<string, string>(),
  method: 'GET',
  json: jest.fn(),
} as unknown as HttpRequest);

describe('util/headers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('coalesces account from guest authorization header', async () => {
    const { coalesceAccountId } = await import('../../src/util/headers');
    const req = buildRequest();
    req.headers.set('authorization', 'Bearer token');
    authenticateBearer.mockResolvedValue({ kind: 'guest', accountId: 'acct-1' });

    const id = await coalesceAccountId(req);

    expect(id).toBe('acct-1');
  });

  it('loads account list for user identity and honors query param', async () => {
    const { coalesceAccountIds } = await import('../../src/util/headers');
    const req = buildRequest('https://example.com/api?accountId=acct-2');
    req.headers.set('authorization', 'Bearer token');
    listAccountsForUser.mockResolvedValue({ accountIds: ['acct-1', 'acct-2'], defaultAccountId: 'acct-1' });
    authenticateBearer.mockResolvedValue({ kind: 'user', userId: 'user-1' });

    const ids = await coalesceAccountIds(req);

    expect(ids).toEqual(['acct-2']);
  });

  it('requires account id and throws when missing', async () => {
    const { requireAccountId } = await import('../../src/util/headers');
    await expect(requireAccountId(buildRequest())).rejects.toThrow('accountId not resolved');
  });

  it('requires account ids and trims values', async () => {
    const { requireAccountIds } = await import('../../src/util/headers');
    const req = buildRequest();
    req.headers.set('authorization', 'Bearer token');
    authenticateBearer.mockResolvedValue({ kind: 'guest', accountId: ' acct-9 ' });
    const ids = await requireAccountIds(req);
    expect(ids).toEqual(['acct-9']);
  });
});
