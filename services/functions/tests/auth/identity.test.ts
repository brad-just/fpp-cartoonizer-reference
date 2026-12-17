jest.mock('../../src/auth/guestTokens', () => ({
  __esModule: true,
  verifyGuestAccessToken: jest.fn(async () => ({ sub: 'guest', sid: 'sess', fid: 'fam', typ: 'guest_access' })),
}));

jest.mock('../../src/util/auth', () => ({
  verifyBearer: jest.fn(async () => ({ sub: 'user' })),
}));

import { authenticateBearer, assertGuest, assertUser, GuestIdentity, UserIdentity } from '../../src/auth/identity';
import { verifyGuestAccessToken } from '../../src/auth/guestTokens';
import { verifyBearer } from '../../src/util/auth';

describe('identity helpers', () => {
  beforeEach(() => {
    (verifyGuestAccessToken as jest.Mock).mockClear();
    (verifyBearer as jest.Mock).mockClear();
  });

  it('authenticates user tokens first', async () => {
    const identity = await authenticateBearer('Bearer token');
    expect(verifyBearer).toHaveBeenCalled();
    expect(identity?.kind).toBe('user');
  });

  it('falls back to guest tokens', async () => {
    (verifyBearer as jest.Mock).mockRejectedValueOnce(new Error('bad'));
    const identity = await authenticateBearer('Bearer token');
    expect(verifyGuestAccessToken).toHaveBeenCalled();
    expect(identity?.kind).toBe('guest');
  });

  it('returns null for invalid tokens', async () => {
    (verifyBearer as jest.Mock).mockRejectedValueOnce(new Error('bad'));
    (verifyGuestAccessToken as jest.Mock).mockRejectedValueOnce(new Error('bad'));
    const identity = await authenticateBearer('Bearer token');
    expect(identity).toBeNull();
  });

  it('asserts guest identity', () => {
    const guest: GuestIdentity = { kind: 'guest', accountId: 'a', sessionId: 's', familyId: 'f', token: '', claims: {} as any };
    expect(assertGuest(guest)).toBe(guest);
    expect(() => assertGuest(null)).toThrow('guest identity required');
  });

  it('asserts user identity', () => {
    const user: UserIdentity = { kind: 'user', userId: 'u', token: '', claims: {} as any };
    expect(assertUser(user)).toBe(user);
    expect(() => assertUser(null)).toThrow('user identity required');
  });
});
