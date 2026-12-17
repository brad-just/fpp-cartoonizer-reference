import {
  ensureGuestSession,
  peekGuestSession,
  clearGuestSession,
  hasGuestOptedIn,
  hasFreshUserAccessToken,
} from './session';

export type AuthState = 'user' | 'guest' | 'none';

async function hasUserSession(): Promise<boolean> {
  return hasFreshUserAccessToken();
}

export async function resolveAuthState(): Promise<AuthState> {
  if (await hasUserSession()) {
    return 'user';
  }

  if (await hasGuestOptedIn()) {
    try {
      const existing = await peekGuestSession();
      if (existing) {
        return 'guest';
      }
      const session = await ensureGuestSession();
      if (session) {
        return 'guest';
      }
    } catch (err) {
      console.warn('[auth] failed to ensure guest session', err);
      await clearGuestSession().catch(() => {});
    }
  }

  return 'none';
}

export async function isAuthenticated(): Promise<boolean> {
  const state = await resolveAuthState();
  return state === 'user' || state === 'guest';
}
