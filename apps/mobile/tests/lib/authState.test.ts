const mockHasFreshUserAccessToken = jest.fn();
const mockHasGuestOptedIn = jest.fn();
const mockPeekGuestSession = jest.fn();
const mockEnsureGuestSession = jest.fn();
const mockClearGuestSession = jest.fn();

jest.mock('@/lib/session', () => ({
  __esModule: true,
  hasFreshUserAccessToken: jest.fn((...args: any[]) => mockHasFreshUserAccessToken(...args)),
  hasGuestOptedIn: jest.fn((...args: any[]) => mockHasGuestOptedIn(...args)),
  peekGuestSession: jest.fn((...args: any[]) => mockPeekGuestSession(...args)),
  ensureGuestSession: jest.fn((...args: any[]) => mockEnsureGuestSession(...args)),
  clearGuestSession: jest.fn((...args: any[]) => mockClearGuestSession(...args)),
}));

import { resolveAuthState, isAuthenticated } from '@/lib/authState';

const resetMocks = () => {
  mockHasFreshUserAccessToken.mockReset();
  mockHasGuestOptedIn.mockReset();
  mockPeekGuestSession.mockReset();
  mockEnsureGuestSession.mockReset();
  mockClearGuestSession.mockReset();
};

describe('authState', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    resetMocks();
    mockClearGuestSession.mockResolvedValue(undefined);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('returns user when a fresh user token exists', async () => {
    mockHasFreshUserAccessToken.mockResolvedValue(true);
    const state = await resolveAuthState();
    expect(state).toBe('user');
    expect(mockHasGuestOptedIn).not.toHaveBeenCalled();
  });

  it('returns guest when opted in with existing session', async () => {
    mockHasFreshUserAccessToken.mockResolvedValue(false);
    mockHasGuestOptedIn.mockResolvedValue(true);
    mockPeekGuestSession.mockResolvedValue({ accountId: 'guest' });

    const state = await resolveAuthState();
    expect(state).toBe('guest');
    expect(mockEnsureGuestSession).not.toHaveBeenCalled();
  });

  it('ensures guest session when missing and opted in', async () => {
    mockHasFreshUserAccessToken.mockResolvedValue(false);
    mockHasGuestOptedIn.mockResolvedValue(true);
    mockPeekGuestSession.mockResolvedValue(null);
    mockEnsureGuestSession.mockResolvedValue({ accountId: 'new' });

    const state = await resolveAuthState();
    expect(state).toBe('guest');
    expect(mockEnsureGuestSession).toHaveBeenCalledWith();
  });

  it('clears guest session when ensure fails', async () => {
    mockHasFreshUserAccessToken.mockResolvedValue(false);
    mockHasGuestOptedIn.mockResolvedValue(true);
    const failure = new Error('boom');
    mockPeekGuestSession.mockRejectedValue(failure);

    const state = await resolveAuthState();
    expect(state).toBe('none');
    expect(mockClearGuestSession).toHaveBeenCalled();
  });

  it('isAuthenticated reflects guest state', async () => {
    mockHasFreshUserAccessToken.mockResolvedValue(false);
    mockHasGuestOptedIn.mockResolvedValue(true);
    mockPeekGuestSession.mockResolvedValue({ accountId: 'guest' });

    await expect(isAuthenticated()).resolves.toBe(true);
  });

  it('isAuthenticated is false when no session exists', async () => {
    mockHasFreshUserAccessToken.mockResolvedValue(false);
    mockHasGuestOptedIn.mockResolvedValue(false);

    await expect(isAuthenticated()).resolves.toBe(false);
  });
});
