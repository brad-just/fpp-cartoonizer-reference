import type { HttpRequest } from '@azure/functions';

import { resolveGuestIdentity, resolveUserIdentity, extractClientMeta } from '../../src/legal/context';
import { authenticateBearer } from '../../src/auth/identity';

jest.mock('../../src/auth/identity', () => ({
  __esModule: true,
  authenticateBearer: jest.fn(),
}));

const authMock = authenticateBearer as jest.MockedFunction<typeof authenticateBearer>;

const createHeaders = (headers: Record<string, string>) => {
  const lower: Record<string, string> = {};
  Object.entries(headers).forEach(([key, value]) => {
    lower[key.toLowerCase()] = value;
  });
  return {
    get: (key: string) => lower[key.toLowerCase()] ?? null,
  };
};

const createRequest = (headers: Record<string, string> = {}): HttpRequest => {
  return {
    headers: createHeaders(headers),
  } as unknown as HttpRequest;
};

describe('legal identity helpers', () => {
  beforeEach(() => {
    authMock.mockReset();
  });

  it('prefers guest identity from x-guest-authorization', async () => {
    authMock.mockResolvedValueOnce({ kind: 'guest', accountId: 'acct', sessionId: 'sess', familyId: 'fam' } as any);
    const req = createRequest({ 'x-guest-authorization': 'Bearer guest-token' });
    const identity = await resolveGuestIdentity(req);
    expect(identity?.sessionId).toBe('sess');
    expect(authMock).toHaveBeenCalledWith('Bearer guest-token');
  });

  it('falls back to authorization header when x-guest token fails', async () => {
    authMock
      .mockImplementationOnce(() => {
        throw new Error('invalid guest header');
      })
      .mockResolvedValueOnce({ kind: 'guest', accountId: 'acct', sessionId: 'sess', familyId: 'fam' } as any);
    const req = createRequest({
      'x-guest-authorization': 'Bearer invalid',
      authorization: 'Bearer user-token',
    });
    const identity = await resolveGuestIdentity(req);
    expect(identity?.accountId).toBe('acct');
    expect(authMock).toHaveBeenCalledTimes(2);
  });

  it('returns null when no guest identity present', async () => {
    authMock.mockResolvedValueOnce({ kind: 'user' } as any);
    const identity = await resolveGuestIdentity(createRequest());
    expect(identity).toBeNull();
  });

  it('resolves user identity only for user tokens', async () => {
    authMock.mockResolvedValueOnce({ kind: 'user', userId: 'user-1' } as any);
    const req = createRequest({ authorization: 'Bearer user-token' });
    const identity = await resolveUserIdentity(req);
    expect(identity?.userId).toBe('user-1');
  });

  it('extracts client metadata preferring forwarded headers', () => {
    const req = createRequest({
      'x-forwarded-for': '198.51.100.10, 203.0.113.12',
      'x-client-ip': '203.0.113.20',
      'user-agent': 'jest',
    });
    const meta = extractClientMeta(req);
    expect(meta.ip).toBe('198.51.100.10');
    expect(meta.userAgent).toBe('jest');
  });
});
