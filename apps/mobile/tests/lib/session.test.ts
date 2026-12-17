const fetchMock = (global as any).__fetchMock as jest.Mock;

const SecureStoreMock = require('../mocks/expo-secure-store').default as {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
  __store: Map<string, string>;
};
const memory = SecureStoreMock.__store as Map<string, string>;
jest.mock('expo-modules-core', () => ({ requireNativeModule: () => ({}) }), { virtual: true });
jest.mock('react-native-get-random-values', () => ({}), { virtual: true });

const mockAuthSession = {
  fetchDiscoveryAsync: jest.fn(),
  refreshAsync: jest.fn(),
};

jest.mock('expo-auth-session', () => ({
  __esModule: true,
  fetchDiscoveryAsync: (...args: any[]) => mockAuthSession.fetchDiscoveryAsync(...args),
  refreshAsync: (...args: any[]) => mockAuthSession.refreshAsync(...args),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

jest.mock('uuid', () => ({
  v4: jest.fn(() => 'uuid-123'),
}));

import {
  ensureGuestSession,
  ensureGuestSessionIfOptedIn,
  buildAuthHeaders,
  rotateGuestSession,
  attachSessionToUser,
  listLinkedAccounts,
  getCookiesConsentStatus,
  acceptCookiesConsent,
} from '@/lib/session';

const SESSION_KEY = 'guest_session_v1';
const GUEST_OPT_IN_KEY = 'guest_opt_in_v1';
const USER_TOKEN_EXPIRY_KEY = 'access_token_expires_at';

const nowSpy = jest.spyOn(Date, 'now');

const jsonResponse = (payload: any, init?: ResponseInit) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });

const storeSession = (session: any) =>
  memory.set(SESSION_KEY, JSON.stringify(session));

describe('session helpers', () => {
  beforeEach(() => {
    memory.clear();
    fetchMock.mockReset();
    SecureStoreMock.getItemAsync.mockClear();
    SecureStoreMock.setItemAsync.mockClear();
    SecureStoreMock.deleteItemAsync.mockClear();
    mockAuthSession.fetchDiscoveryAsync.mockReset();
    mockAuthSession.refreshAsync.mockReset();
    nowSpy.mockReturnValue(1_000_000);
  });

  afterAll(() => {
    nowSpy.mockRestore();
  });

  it('initializes a new guest session when missing', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        accountId: 'acct1',
        access_token: 'guest-access',
        refresh_token: 'guest-refresh',
        expires_in: 3600,
      })
    );

    const session = await ensureGuestSession();

    expect(fetchMock).toHaveBeenCalledWith('http://api.test/auth/guest/init', expect.any(Object));
    expect(session.accessToken).toBe('guest-access');
    expect(memory.has(SESSION_KEY)).toBe(true);
  });

  it('falls back to legacy session when init fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('fail', { status: 500 }));
    const session = await ensureGuestSession();
    expect(session.accessToken.startsWith('legacy-access.')).toBe(true);
    expect(memory.get(SESSION_KEY)).toBeDefined();
  });

  it('resolves opted-in sessions via ensureGuestSessionIfOptedIn', async () => {
    memory.set(GUEST_OPT_IN_KEY, '1');
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        accountId: 'acct2',
        access_token: 'guest-two',
        refresh_token: 'guest-two-refresh',
        expires_in: 3600,
      })
    );

    const session = await ensureGuestSessionIfOptedIn();
    expect(session?.accessToken).toBe('guest-two');
  });

  it('builds auth headers for signed-in users with guest session', async () => {
    memory.set('access_token', 'user-token');
    memory.set(USER_TOKEN_EXPIRY_KEY, String(Math.floor(Date.now() / 1000) + 3600));
    storeSession({
      accountId: 'acct3',
      accessToken: 'guest-token',
      refreshToken: 'guest-refresh',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });

    const headers = await buildAuthHeaders();
    expect(headers.authorization).toBe('Bearer user-token');
    expect(headers['x-guest-authorization']).toBe('Bearer guest-token');
  });

  it('builds auth headers for guest-only flows', async () => {
    memory.delete('access_token');
    storeSession({
      accountId: 'acct4',
      accessToken: 'guest-only',
      refreshToken: 'guest-refresh',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });

    const headers = await buildAuthHeaders();
    expect(headers.authorization).toBe('Bearer guest-only');
  });

  it('rotates guest session unless legacy token', async () => {
    const legacy = {
      accountId: 'legacy',
      accessToken: 'legacy-access.token',
      refreshToken: 'legacy-refresh',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    };
    storeSession(legacy);
    const resultLegacy = await rotateGuestSession();
    expect(resultLegacy).toEqual(legacy);

    const active = {
      accountId: 'acct5',
      accessToken: 'guest-active',
      refreshToken: 'refresh-guest',
      expiresAt: Math.floor(Date.now() / 1000) + 100,
    };
    storeSession(active);
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        accountId: 'acct5',
        access_token: 'guest-new',
        refresh_token: 'refresh-new',
        expires_in: 3600,
      })
    );
    const rotated = await rotateGuestSession();
    expect(rotated.accessToken).toBe('guest-new');
  });

  it('attaches session to user and replaces session when payload returned', async () => {
    storeSession({
      accountId: 'acct6',
      accessToken: 'guest-token',
      refreshToken: 'refresh-guest',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ session: { accountId: 'acct6', access_token: 'updated', refresh_token: 'r2', expires_in: 1000 } })
    );

    const response = await attachSessionToUser('user-token');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/me/accounts/attach',
      expect.objectContaining({
        method: 'POST',
      })
    );
    expect(response).toEqual(expect.objectContaining({ session: expect.any(Object) }));
  });

  it('lists linked accounts and handles legacy sessions', async () => {
    storeSession({
      accountId: 'legacy-acct',
      accessToken: 'legacy-access.token',
      refreshToken: 'legacy-refresh',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    const legacy = await listLinkedAccounts('user-token');
    expect(legacy).toEqual(['legacy-acct']);

    storeSession({
      accountId: 'acct7',
      accessToken: 'guest-token',
      refreshToken: 'refresh-guest',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse({ accountIds: ['a', 'b'] }));

    const accounts = await listLinkedAccounts('user-token');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/me/accounts',
      expect.objectContaining({ method: 'GET' })
    );
    expect(accounts).toEqual(['a', 'b']);
  });

  it('fetches cookies consent status with document', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          accountId: 'acct-cookies',
          access_token: 'guest-cookie',
          refresh_token: 'guest-cookie-refresh',
          expires_in: 3600,
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          acceptedAt: '2024-05-05T00:00:00.000Z',
          categories: { essential: true, marketing: false, analytics: false },
          document: { id: 'cookies-notice', version: 'v2' },
        })
      );

    const res = await getCookiesConsentStatus();
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/session/cookies', expect.any(Object));
    expect(res.acceptedAt).toBe('2024-05-05T00:00:00.000Z');
    expect(res.categories).toMatchObject({ essential: true, marketing: false, analytics: false });
    expect(res.document).toMatchObject({ id: 'cookies-notice', version: 'v2' });
  });

  it('accepts cookies consent', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          accountId: 'acct-cookies',
          access_token: 'guest-cookie',
          refresh_token: 'guest-cookie-refresh',
          expires_in: 3600,
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          acceptedAt: '2024-06-06T00:00:00.000Z',
          version: 'v2',
          noticeId: 'cookies-notice',
          categories: { essential: true, marketing: true, analytics: true },
        })
      );
    const res = await acceptCookiesConsent({ essential: true, marketing: true, analytics: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api.test/session/cookies/accept',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ categories: { essential: true, marketing: true, analytics: true } }),
      })
    );
    expect(res).toMatchObject({
      acceptedAt: '2024-06-06T00:00:00.000Z',
      version: 'v2',
      noticeId: 'cookies-notice',
      categories: { essential: true, marketing: true, analytics: true },
    });
  });
});
