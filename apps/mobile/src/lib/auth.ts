// apps/mobile/src/lib/auth.ts
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { B2C } from './auth.config';
import {
  attachSessionToUser,
  restoreGuestBackup,
  clearGuestSession,
  hasGuestOptedIn,
  setGuestOptIn,
  clearUserAuthTokens,
} from './session';
import { clearCartStore } from '@/stores/cart';

WebBrowser.maybeCompleteAuthSession();

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const owner = Constants.expoConfig?.owner;
const slug  = Constants.expoConfig?.slug;

function makeRedirectUri() {
  return AuthSession.makeRedirectUri({ scheme: B2C.scheme, path: '--/expo-auth-session' });
}

async function getDiscovery() {
  // CIAM discovery: https://{subdomain}.ciamlogin.com/{tenantId}/v2.0/.well-known/openid-configuration
  const issuer = `https://${B2C.domain}/${B2C.tenantId}/v2.0`;
  return AuthSession.fetchDiscoveryAsync(issuer);
}

export async function signIn() {
  const redirectUri = makeRedirectUri();
  const discovery = await getDiscovery(); // if wrong → JSON parse error upstream

  const request = new AuthSession.AuthRequest({
    clientId: B2C.clientId,
    responseType: AuthSession.ResponseType.Code,
    scopes: B2C.scopes,
    redirectUri,
  });

  const res = await request.promptAsync(discovery);
  if (res.type !== 'success') throw new Error('Sign-in cancelled');

  const token = await AuthSession.exchangeCodeAsync(
    {
      code: res.params.code,
      clientId: B2C.clientId,
      redirectUri,
      extraParams: { code_verifier: request.codeVerifier! },
    },
    discovery
  );

  await SecureStore.setItemAsync('id_token', token.idToken ?? '');
  await SecureStore.setItemAsync('access_token', token.accessToken ?? '');
  if (token.refreshToken) await SecureStore.setItemAsync('refresh_token', token.refreshToken);
  const expiresIn = token.expiresIn ?? (token as any)?.expires_in;
  if (expiresIn) {
    const expiresAt = Math.floor(Date.now() / 1000) + Number(expiresIn);
    await SecureStore.setItemAsync('access_token_expires_at', String(expiresAt));
  }

  if (token.accessToken) {
    try {
      await attachSessionToUser(token.accessToken);
    } catch (err) {
      console.warn('[auth] attach failed', err);
    }
  }

  return token;
}

export async function signOut(): Promise<void> {
  const rawUserToken = await SecureStore.getItemAsync('access_token').catch(() => null);
  const hadUserSession = !!rawUserToken?.trim();
  const hadGuestOptIn = await hasGuestOptedIn();

  await clearUserAuthTokens('manual');
  if (hadUserSession) {
    const restored = await restoreGuestBackup().catch(() => false);
    if (!restored) {
      await clearGuestSession().catch(() => {});
    }
  } else if (hadGuestOptIn) {
    await setGuestOptIn(false).catch(() => {});
  }
  clearCartStore();
  // If you keep anything in memory (e.g., a module-level auth state), reset it here.
  // Example: currentSession = null;
}

export async function getUserAccessToken(): Promise<string | null> {
  const token = await SecureStore.getItemAsync('access_token');
  const trimmed = token?.trim();
  return trimmed ? trimmed : null;
}
