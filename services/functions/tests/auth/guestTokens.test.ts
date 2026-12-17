process.env.GUEST_JWK_PRIVATE = JSON.stringify({
  kty: 'oct',
  k: Buffer.from('secret').toString('base64url'),
});
process.env.GUEST_JWK_PUBLIC = JSON.stringify({
  kty: 'oct',
  k: Buffer.from('secret').toString('base64url'),
});
process.env.GUEST_JWT_ALG = 'HS256';

import { mintGuestTokens, verifyGuestAccessToken, verifyGuestRefreshToken, hashRefreshToken } from '../../src/auth/guestTokens';

describe('guestTokens', () => {
  it('mints tokens with expected claims and TTLs', async () => {
    const tokens = await mintGuestTokens({ accountId: 'acct', familyId: 'fam', sessionId: 'sess' });
    expect(tokens.accessToken).toBeDefined();
    expect(tokens.refreshToken).toBeDefined();
    expect(tokens.accountId).toBe('acct');
    expect(tokens.familyId).toBe('fam');
    expect(tokens.sessionId).toBe('sess');
    expect(tokens.expiresIn).toBeGreaterThan(0);
  });

  it('verifies access and refresh tokens', async () => {
    const { accessToken, refreshToken } = await mintGuestTokens();
    const access = await verifyGuestAccessToken(accessToken);
    expect(access.typ).toBe('guest_access');
    const refresh = await verifyGuestRefreshToken(refreshToken);
    expect(refresh.typ).toBe('guest_refresh');
  });

  it('hashes refresh tokens deterministically', () => {
    expect(hashRefreshToken('token')).toBe(hashRefreshToken('token'));
  });
});
