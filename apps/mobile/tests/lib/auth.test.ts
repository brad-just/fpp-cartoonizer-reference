const SecureStoreMock = require('../mocks/expo-secure-store').default as {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
  __store: Map<string, string>;
};

const mockMemory = SecureStoreMock.__store as Map<string, string>;

jest.mock('expo-auth-session', () => {
  const promptAsync = jest.fn();
  const fetchDiscoveryAsync = jest.fn();
  const exchangeCodeAsync = jest.fn();
  const makeRedirectUri = jest.fn(() => 'app://redirect');

  class MockAuthRequest {
    config: any;
    codeVerifier = 'verifier';
    promptAsync = promptAsync;
    constructor(config: any) {
      this.config = config;
    }
  }

  return {
    __esModule: true,
    __mocks: {
      promptAsync,
      fetchDiscoveryAsync,
      exchangeCodeAsync,
      makeRedirectUri,
    },
    ResponseType: { Code: 'code' },
    AuthRequest: MockAuthRequest,
    makeRedirectUri,
    fetchDiscoveryAsync,
    exchangeCodeAsync,
  };
});

jest.mock('expo-web-browser', () => ({
  __esModule: true,
  maybeCompleteAuthSession: jest.fn(),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    executionEnvironment: 'bare',
  },
  ExecutionEnvironment: {
    StoreClient: 'store',
  },
}));

jest.mock('react-native-get-random-values', () => ({}), { virtual: true });

jest.mock('@/lib/session', () => ({
  __esModule: true,
  attachSessionToUser: jest.fn(() => Promise.resolve()),
  restoreGuestBackup: jest.fn(() => Promise.resolve(false)),
  clearGuestSession: jest.fn(() => Promise.resolve()),
  hasGuestOptedIn: jest.fn(() => Promise.resolve(false)),
  setGuestOptIn: jest.fn(() => Promise.resolve()),
  clearUserAuthTokens: jest.fn(() => Promise.resolve()),
}));

jest.mock('@/stores/cart', () => ({
  __esModule: true,
  clearCartStore: jest.fn(),
}));

import { getUserAccessToken, signIn, signOut } from '@/lib/auth';

const authSessionModule = jest.requireMock('expo-auth-session') as {
  __mocks: {
    promptAsync: jest.Mock;
    fetchDiscoveryAsync: jest.Mock;
    exchangeCodeAsync: jest.Mock;
    makeRedirectUri: jest.Mock;
  };
};

const mockAuthSession = authSessionModule.__mocks;

const sessionMocks = jest.requireMock('@/lib/session') as {
  attachSessionToUser: jest.Mock;
  restoreGuestBackup: jest.Mock;
  clearGuestSession: jest.Mock;
  hasGuestOptedIn: jest.Mock;
  setGuestOptIn: jest.Mock;
  clearUserAuthTokens: jest.Mock;
};

const cartMocks = jest.requireMock('@/stores/cart') as {
  clearCartStore: jest.Mock;
};

describe('auth helpers', () => {
  const resetSessionMocks = () => {
    sessionMocks.attachSessionToUser.mockReset();
    sessionMocks.attachSessionToUser.mockResolvedValue(undefined);
    sessionMocks.restoreGuestBackup.mockReset();
    sessionMocks.restoreGuestBackup.mockResolvedValue(false);
    sessionMocks.clearGuestSession.mockReset();
    sessionMocks.clearGuestSession.mockResolvedValue(undefined);
    sessionMocks.hasGuestOptedIn.mockReset();
    sessionMocks.hasGuestOptedIn.mockResolvedValue(false);
    sessionMocks.setGuestOptIn.mockReset();
    sessionMocks.setGuestOptIn.mockResolvedValue(undefined);
    sessionMocks.clearUserAuthTokens.mockReset();
    sessionMocks.clearUserAuthTokens.mockResolvedValue(undefined);
  };

  beforeEach(() => {
    mockMemory.clear();
    SecureStoreMock.getItemAsync.mockClear();
    SecureStoreMock.setItemAsync.mockClear();
    SecureStoreMock.deleteItemAsync.mockClear();
    Object.values(mockAuthSession).forEach((mock) => {
      (mock as jest.Mock).mockReset();
    });
    resetSessionMocks();
    cartMocks.clearCartStore.mockReset();
  });

  it('returns trimmed access tokens', async () => {
    mockMemory.set('access_token', '  user-token  ');
    await expect(getUserAccessToken()).resolves.toBe('user-token');
  });

  it('returns null for missing tokens', async () => {
    mockMemory.set('access_token', '   ');
    await expect(getUserAccessToken()).resolves.toBeNull();
  });

  it('signIn stores tokens and attaches guest session', async () => {
    mockAuthSession.promptAsync.mockResolvedValueOnce({ type: 'success', params: { code: 'auth-code' } });
    mockAuthSession.fetchDiscoveryAsync.mockResolvedValueOnce({ issuer: 'issuer' });
    mockAuthSession.exchangeCodeAsync.mockResolvedValueOnce({
      accessToken: 'user-token',
      refreshToken: 'refresh-token',
      idToken: 'id-token',
      expiresIn: 1200,
    });

    await signIn();

    expect(SecureStoreMock.setItemAsync).toHaveBeenCalledWith('id_token', 'id-token');
    expect(SecureStoreMock.setItemAsync).toHaveBeenCalledWith('access_token', 'user-token');
    expect(SecureStoreMock.setItemAsync).toHaveBeenCalledWith('refresh_token', 'refresh-token');
    expect(sessionMocks.attachSessionToUser).toHaveBeenCalledWith('user-token');
  });

  it('signOut clears user session and restores backup when user existed', async () => {
    mockMemory.set('access_token', ' user ');
    sessionMocks.hasGuestOptedIn.mockResolvedValue(false);
    sessionMocks.restoreGuestBackup.mockResolvedValue(true);

    await signOut();

    expect(sessionMocks.clearUserAuthTokens).toHaveBeenCalledWith('manual');
    expect(sessionMocks.restoreGuestBackup).toHaveBeenCalled();
    expect(sessionMocks.clearGuestSession).not.toHaveBeenCalled();
    expect(cartMocks.clearCartStore).toHaveBeenCalled();
  });

  it('signOut revokes guest opt-in when no user token exists', async () => {
    mockMemory.set('access_token', '   ');
    sessionMocks.hasGuestOptedIn.mockResolvedValue(true);
    sessionMocks.restoreGuestBackup.mockResolvedValue(false);

    await signOut();

    expect(sessionMocks.setGuestOptIn).toHaveBeenCalledWith(false);
    expect(cartMocks.clearCartStore).toHaveBeenCalled();
  });
});
