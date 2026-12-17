import 'react-native-get-random-values';
import * as SecureStore from 'expo-secure-store';
import { v4 as uuidv4 } from 'uuid';
import * as AuthSession from 'expo-auth-session';
import { resolveApiBase } from './api.base';
import { B2C } from './auth.config';
import { emitForcedSignOut, ForcedSignOutReason } from './authEvents';

const API_BASE = resolveApiBase();
const SESSION_KEY = 'guest_session_v1';
const SESSION_BACKUP_KEY = 'guest_session_backup_v1';
const GUEST_OPT_IN_KEY = 'guest_opt_in_v1';
const REFRESH_MARGIN_SECONDS = 45;
const GUEST_AUTH_HEADER = 'x-guest-authorization';
export const USER_TOKEN_EXPIRY_KEY = 'access_token_expires_at';

export type GuestSession = {
  accountId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch seconds
};

let inFlight: Promise<GuestSession> | null = null;

async function loadSession(): Promise<GuestSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GuestSession;
    if (!parsed.accountId || !parsed.refreshToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function persistSession(session: GuestSession | null) {
  if (!session) {
    await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => {});
    return;
  }
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

async function persistBackup(session: GuestSession | null) {
  if (!session) {
    await SecureStore.deleteItemAsync(SESSION_BACKUP_KEY).catch(() => {});
    return;
  }
  await SecureStore.setItemAsync(SESSION_BACKUP_KEY, JSON.stringify(session));
}

async function setGuestOptInFlag(enabled: boolean) {
  if (enabled) {
    await SecureStore.setItemAsync(GUEST_OPT_IN_KEY, '1').catch(() => {});
  } else {
    await SecureStore.deleteItemAsync(GUEST_OPT_IN_KEY).catch(() => {});
  }
}

function needsRefresh(session: GuestSession) {
  const now = Date.now() / 1000;
  return session.expiresAt - now <= REFRESH_MARGIN_SECONDS;
}

async function requestNewGuestSession(): Promise<GuestSession> {
  const res = await fetch(`${API_BASE}/auth/guest/init`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`guest init failed: ${res.status} ${detail}`);
  }
  const data = await res.json();
  return normaliseSessionResponse(data);
}

async function requestRefresh(refreshToken: string): Promise<GuestSession> {
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${refreshToken}`,
    },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`refresh failed: ${res.status} ${detail}`);
  }
  const data = await res.json();
  return normaliseSessionResponse(data);
}

function normaliseSessionResponse(data: any): GuestSession {
  if (!data?.accountId) throw new Error('missing accountId');
  if (!data?.access_token) throw new Error('missing access_token');
  if (!data?.refresh_token) throw new Error('missing refresh_token');
  if (!data?.expires_in) throw new Error('missing expires_in');
  const now = Math.floor(Date.now() / 1000);
  return {
    accountId: String(data.accountId),
    accessToken: String(data.access_token),
    refreshToken: String(data.refresh_token),
    expiresAt: now + Number(data.expires_in),
  };
}

async function ensureLegacySession(): Promise<GuestSession> {
  const existing = await loadSession();
  if (existing) return existing;
  const accountId = uuidv4();
  const session: GuestSession = {
    accountId,
    accessToken: `legacy-access.${accountId}`,
    refreshToken: `legacy-refresh.${accountId}`,
    expiresAt: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365,
  };
  await persistSession(session);
  return session;
}

async function ensureSessionInternal(forceRefresh = false): Promise<GuestSession> {
  const existing = await loadSession();
  if (!existing || forceRefresh) {
    try {
      const session = await requestNewGuestSession();
      await persistSession(session);
      return session;
    } catch (err) {
      console.warn('[guest-session] init failed; using legacy session', err);
      return ensureLegacySession();
    }
  }
  if (needsRefresh(existing)) {
    const refreshed = await requestRefresh(existing.refreshToken).catch(async (err) => {
      console.warn('[guest-session] refresh failed; reinitialising', err);
      try {
        const session = await requestNewGuestSession();
        await persistSession(session);
        return session;
      } catch (e) {
        console.warn('[guest-session] refresh + init failed; using legacy session', e);
        return ensureLegacySession();
      }
    });
    await persistSession(refreshed);
    return refreshed;
  }
  return existing;
}

export async function ensureGuestSession(forceRefresh = false): Promise<GuestSession> {
  if (!inFlight) {
    inFlight = ensureSessionInternal(forceRefresh).finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

export async function hasGuestOptedIn(): Promise<boolean> {
  const value = await SecureStore.getItemAsync(GUEST_OPT_IN_KEY).catch(() => null);
  return value === '1';
}

export async function setGuestOptIn(enabled: boolean): Promise<void> {
  await setGuestOptInFlag(enabled);
}

export async function beginGuestSession(): Promise<GuestSession> {
  await setGuestOptInFlag(true);
  try {
    return await ensureGuestSession();
  } catch (err) {
    await setGuestOptInFlag(false);
    throw err;
  }
}

export async function ensureGuestSessionIfOptedIn(forceRefresh = false): Promise<GuestSession | null> {
  const optedIn = await hasGuestOptedIn();
  if (!optedIn) return null;
  try {
    return await ensureGuestSession(forceRefresh);
  } catch (err) {
    console.warn('[guest-session] ensure failed despite opt-in', err);
    return null;
  }
}

export async function peekGuestSession(): Promise<GuestSession | null> {
  return loadSession();
}

export async function getGuestAccessToken(): Promise<string> {
  const session = await ensureGuestSession();
  if (needsRefresh(session)) {
    return (await ensureGuestSession(true)).accessToken;
  }
  return session.accessToken;
}

export async function getGuestAccountId(): Promise<string> {
  const session = await ensureGuestSession();
  return session.accountId;
}

export async function clearGuestSession() {
  await persistSession(null);
}

export async function clearUserAuthTokens(reason: ForcedSignOutReason = 'unknown') {
  const KEYS = [
    'auth',
    'access_token',
    'refresh_token',
    'id_token',
    'account',
    USER_TOKEN_EXPIRY_KEY,
    'token_type',
  ];
  await Promise.all(KEYS.map((key) => SecureStore.deleteItemAsync(key).catch(() => {})));
  emitForcedSignOut(reason);
}

export async function restoreGuestBackup() {
  const raw = await SecureStore.getItemAsync(SESSION_BACKUP_KEY);
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as GuestSession;
    await persistSession(parsed);
    await persistBackup(null);
    return true;
  } catch {
    await persistBackup(null);
    return false;
  }
}

export async function replaceGuestSession(payload: any) {
  const session = normaliseSessionResponse(payload);
  await persistSession(session);
  return session;
}

export async function rotateGuestSession() {
  const current = await ensureGuestSession();
  if (current.accessToken.startsWith('legacy-')) {
    return current;
  }
  const next = await requestRefresh(current.refreshToken);
  await persistSession(next);
  return next;
}

export async function attachSessionToUser(userAccessToken: string) {
  const session = await ensureGuestSession();
  if (session.accessToken.startsWith('legacy-')) {
    console.warn('[guest-session] attach skipped (legacy session)');
    return { skipped: true };
  }
  const existing = await peekGuestSession();
  if (existing && !existing.accessToken.startsWith('legacy-')) {
    const backupExists = await SecureStore.getItemAsync(SESSION_BACKUP_KEY);
    if (!backupExists) {
      await persistBackup(existing);
    }
  }
  const res = await fetch(`${API_BASE}/me/accounts/attach`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${userAccessToken}`,
      [GUEST_AUTH_HEADER]: `Bearer ${session.accessToken}`,
    },
    body: JSON.stringify({ accountId: session.accountId }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`attach failed: ${res.status} ${detail}`);
  }
  const payload = await res.json().catch(() => ({}));
  if (payload?.session) {
    await replaceGuestSession(payload.session);
  }
  return payload;
}

export async function listLinkedAccounts(userAccessToken: string): Promise<string[]> {
  const session = await ensureGuestSession();
  if (session.accessToken.startsWith('legacy-')) {
    return [session.accountId];
  }
  const res = await fetch(`${API_BASE}/me/accounts`, {
    method: 'GET',
    headers: {
      authorization: `Bearer ${userAccessToken}`,
    },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`list accounts failed: ${res.status} ${detail}`);
  }
  const payload = await res.json().catch(() => ({}));
  const arr = Array.isArray(payload) ? payload : payload?.accountIds || [];
  return arr.map(String);
}

export const GuestTokens = {
  ensure: ensureGuestSession,
  clear: clearGuestSession,
  replace: replaceGuestSession,
  rotate: rotateGuestSession,
  attachSessionToUser,
  listLinkedAccounts,
};

export async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const userToken = await getValidUserAccessToken();
  if (userToken) {
    headers.authorization = `Bearer ${userToken}`;
    const existingGuest = await peekGuestSession();
    if (existingGuest && !existingGuest.accessToken.startsWith('legacy-')) {
      const token = needsRefresh(existingGuest)
        ? (await getGuestAccessToken())
        : existingGuest.accessToken;
      headers[GUEST_AUTH_HEADER] = `Bearer ${token}`;
    }
  } else {
    let session = await peekGuestSession();
    if (!session) {
      try {
        session = await ensureGuestSession();
      } catch (err) {
        console.warn('[guest-session] auto-init failed', err);
      }
    }
    if (session) {
      const token = needsRefresh(session)
        ? (await getGuestAccessToken())
        : session.accessToken;
      headers.authorization = `Bearer ${token}`;
    }
  }
  return headers;
}

type CookiesDocument = {
  id: string;
  title: string;
  version: string;
  acknowledgementText?: string;
  descriptionBlocks?: Array<{ type?: string; text?: string; items?: string[] }>;
  previewBullets?: string[];
  updatedAt?: string;
};

export type CookieConsentCategories = {
  essential: boolean;
  marketing: boolean;
  analytics: boolean;
};

export async function getCookiesConsentStatus(): Promise<{
  acceptedAt: string | null;
  categories?: CookieConsentCategories | null;
  document?: CookiesDocument | null;
}> {
  const headers = await buildAuthHeaders();
  const res = await fetch(`${API_BASE}/session/cookies`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`cookies status failed: ${res.status} ${detail}`.trim());
  }
  const data = await res.json().catch(() => ({}));
  return {
    acceptedAt: data?.acceptedAt ?? null,
    categories: data?.categories ?? null,
    document: data?.document ?? null,
  };
}

export async function acceptCookiesConsent(
  categories?: CookieConsentCategories | null
): Promise<{ acceptedAt: string; version?: string; noticeId?: string; categories?: CookieConsentCategories | null }> {
  const sendRequest = async () => {
    const headers = await buildAuthHeaders();
    return fetch(`${API_BASE}/session/cookies/accept`, {
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
      },
      body: categories ? JSON.stringify({ categories }) : undefined,
    });
  };

  let res = await sendRequest();
  if (!res.ok && res.status === 401) {
    try {
      await ensureGuestSession(true);
    } catch {
      // ignore refresh failures; we'll surface the retry error
    }
    res = await sendRequest();
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`cookies accept failed: ${res.status} ${detail}`.trim());
  }
  const data = await res.json().catch(() => ({}));
  return {
    acceptedAt: data?.acceptedAt ?? new Date().toISOString(),
    version: data?.version,
    noticeId: data?.noticeId,
    categories: data?.categories ?? categories ?? null,
  };
}

async function getValidUserAccessToken(): Promise<string | null> {
  const raw = await SecureStore.getItemAsync('access_token');
  const token = raw?.trim();
  if (!token) return null;

  const expiresRaw = await SecureStore.getItemAsync(USER_TOKEN_EXPIRY_KEY);
  const expiresAt = expiresRaw ? Number(expiresRaw) : 0;
  const now = Math.floor(Date.now() / 1000);
  if (!expiresAt || expiresAt - REFRESH_MARGIN_SECONDS > now) {
    return token;
  }

  const refreshed = await refreshUserAccessToken();
  return refreshed ?? null;
}

async function refreshUserAccessToken(): Promise<string | null> {
  const refreshToken = await SecureStore.getItemAsync('refresh_token');
  if (!refreshToken) return null;

  try {
    const issuer = `https://${B2C.domain}/${B2C.tenantId}/v2.0`;
    const discovery = await AuthSession.fetchDiscoveryAsync(issuer);
    const token = await AuthSession.refreshAsync(
      {
        clientId: B2C.clientId,
        refreshToken,
        scopes: B2C.scopes,
      },
      discovery
    );

    if (token?.accessToken) {
      await SecureStore.setItemAsync('access_token', token.accessToken);
      if (token.refreshToken) {
        await SecureStore.setItemAsync('refresh_token', token.refreshToken);
      }
      const expiresIn = token.expiresIn ?? (token as any)?.expires_in;
      if (expiresIn) {
        const expiresAt = Math.floor(Date.now() / 1000) + Number(expiresIn);
        await SecureStore.setItemAsync(USER_TOKEN_EXPIRY_KEY, String(expiresAt));
      }
      return token.accessToken;
    }
    await clearUserAuthTokens('refresh_failed');
    return null;
  } catch (err: any) {
    console.warn('[auth] token refresh failed', err?.message || err);
    await clearUserAuthTokens('refresh_failed');
  }
  return null;
}

export async function hasFreshUserAccessToken(): Promise<boolean> {
  const raw = await SecureStore.getItemAsync('access_token').catch(() => null);
  const token = raw?.trim();
  if (!token) return false;
  const expiresRaw = await SecureStore.getItemAsync(USER_TOKEN_EXPIRY_KEY).catch(() => null);
  if (!expiresRaw) return true;
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt)) return true;
  const now = Math.floor(Date.now() / 1000);
  return expiresAt - REFRESH_MARGIN_SECONDS > now;
}
