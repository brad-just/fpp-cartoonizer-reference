import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';

import { attachSessionToUser } from '@shared/lib/session';

WebBrowser.maybeCompleteAuthSession();

type ExtraConfig = Record<string, any>;
const extra: ExtraConfig = ((Constants as any)?.expoConfig?.extra ?? {}) as ExtraConfig;
const DEFAULT_B2C = {
  B2C_TENANT: 'contoso.onmicrosoft.com',
  B2C_TENANT_ID: '00000000-0000-0000-0000-000000000000',
  B2C_DOMAIN: 'contoso.ciamlogin.com',
  B2C_POLICY: 'B2C_1_susi',
  B2C_CLIENT_ID: '11111111-1111-1111-1111-111111111111',
};
type B2CKey = keyof typeof DEFAULT_B2C;

const getExtra = (key: string, fallback = '') => {
  const value = extra[key];
  if (value == null) return fallback;
  return String(value);
};

function resolveB2C(): {
  domain: string;
  tenantId: string;
  clientId: string;
  policy: string;
} {
  const resolved: Record<B2CKey, string> = {
    B2C_TENANT: '',
    B2C_TENANT_ID: '',
    B2C_DOMAIN: '',
    B2C_POLICY: '',
    B2C_CLIENT_ID: '',
  };
  (Object.keys(DEFAULT_B2C) as B2CKey[]).forEach((key) => {
    const envKey = `EXPO_PUBLIC_${key}`;
    const envVal = (process.env as any)?.[envKey] || (process.env as any)?.[key];
    const chosen =
      (typeof envVal === 'string' && envVal.trim()) ||
      getExtra(key, '') ||
      DEFAULT_B2C[key];
    resolved[key] = String(chosen);
  });
  const domain = resolved.B2C_DOMAIN.trim();
  const tenantId = (resolved.B2C_TENANT_ID || resolved.B2C_TENANT).trim();
  const clientId = resolved.B2C_CLIENT_ID.trim();
  const policy = resolved.B2C_POLICY.trim();
  return { domain, tenantId, clientId, policy };
}

const B2C = resolveB2C();

const SCOPES =
  Array.isArray(extra.B2C_SCOPES) && extra.B2C_SCOPES.length
    ? extra.B2C_SCOPES.map((scope: any) => String(scope))
    : ['openid', 'profile', 'offline_access', 'api://22222222-2222-2222-2222-222222222222/user_impersonation'];

function makeRedirectUri() {
  return AuthSession.makeRedirectUri({
    path: '--/expo-auth-session',
    preferLocalhost: true,
    useProxy: false,
  });
}

async function getDiscovery() {
  if (!B2C.domain || !B2C.tenantId) {
    throw new Error('Missing B2C configuration (domain or tenant).');
  }
  // Mirror mobile: CIAM discovery https://{domain}/{tenantId}/v2.0/.well-known/openid-configuration
  const issuer = `https://${B2C.domain}/${B2C.tenantId}/v2.0`;
  return AuthSession.fetchDiscoveryAsync(issuer);
}

export async function signInWeb() {
  const discovery = await getDiscovery();
  const redirectUri = makeRedirectUri();
  if (!B2C.clientId) {
    throw new Error('Missing B2C client ID.');
  }

  const request = new AuthSession.AuthRequest({
    clientId: B2C.clientId,
    responseType: AuthSession.ResponseType.Code,
    scopes: SCOPES,
    redirectUri,
  });

  const authUrl = await request.makeAuthUrlAsync(discovery);
  const result = await request.promptAsync(discovery, { useProxy: false });
  if (result.type !== 'success') {
    throw new Error('Sign-in cancelled');
  }

  const token = await AuthSession.exchangeCodeAsync(
    {
      code: result.params.code,
      clientId: B2C.clientId,
      redirectUri,
      extraParams: { code_verifier: request.codeVerifier! },
    },
    discovery
  );

  await SecureStore.setItemAsync('id_token', token.idToken ?? '');
  await SecureStore.setItemAsync('access_token', token.accessToken ?? '');
  if (token.refreshToken) {
    await SecureStore.setItemAsync('refresh_token', token.refreshToken);
  }
  const expiresIn = token.expiresIn ?? (token as any)?.expires_in;
  if (expiresIn) {
    const expiresAt = Math.floor(Date.now() / 1000) + Number(expiresIn);
    await SecureStore.setItemAsync('access_token_expires_at', String(expiresAt));
  }

  if (token.accessToken) {
    try {
      await attachSessionToUser(token.accessToken);
    } catch (err) {
      console.warn('[auth-web] attach failed', err);
    }
  }

  return token;
}
