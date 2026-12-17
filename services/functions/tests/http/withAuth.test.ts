import { HttpRequest, InvocationContext } from '@azure/functions';

jest.mock('../../src/auth/identity', () => ({
  __esModule: true,
  authenticateBearer: jest.fn(),
  assertGuest: jest.requireActual('../../src/auth/identity').assertGuest,
  assertUser: jest.requireActual('../../src/auth/identity').assertUser,
}));

import { requireIdentity, requireGuest, requireUser } from '../../src/http/withAuth';
import { authenticateBearer } from '../../src/auth/identity';

const createRequest = (authorization?: string): HttpRequest =>
  ({
    headers: new Map(authorization ? [['authorization', authorization]] : []),
  } as unknown as HttpRequest);

const createContext = () =>
  ({
    error: jest.fn(),
  } as unknown as InvocationContext);

describe('withAuth middleware', () => {
  beforeEach(() => {
    (authenticateBearer as jest.Mock).mockReset();
  });

  it('returns 401 when identity missing', async () => {
    (authenticateBearer as jest.Mock).mockResolvedValueOnce(null);
    const handler = requireIdentity(async () => ({ status: 200 }));
    const res = await handler(createRequest(), createContext());
    expect(res.status).toBe(401);
  });

  it('invokes handler when identity present', async () => {
    (authenticateBearer as jest.Mock).mockResolvedValueOnce({ kind: 'user' });
    const authed = jest.fn().mockResolvedValue({ status: 200 });
    const handler = requireIdentity(authed);
    await handler(createRequest('Bearer token'), createContext());
    expect(authed).toHaveBeenCalled();
  });

  it('requires guest identity', async () => {
    (authenticateBearer as jest.Mock).mockResolvedValueOnce({ kind: 'guest', accountId: 'a', sessionId: 's', familyId: 'f' });
    const guestHandler = jest.fn().mockResolvedValue({ status: 200 });
    await requireGuest(guestHandler)(createRequest('Bearer token'), createContext());
    expect(guestHandler).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ kind: 'guest' }));
  });

  it('requires user identity', async () => {
    (authenticateBearer as jest.Mock).mockResolvedValueOnce({ kind: 'user', userId: 'u' });
    const userHandler = jest.fn().mockResolvedValue({ status: 200 });
    await requireUser(userHandler)(createRequest('Bearer token'), createContext());
    expect(userHandler).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ kind: 'user' }));
  });
});
