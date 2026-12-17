// apps/mobile/src/lib/auth.config.ts
import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, any>;
const get = (k: string) => String(extra[k] ?? '');

export const B2C = {
  domain: get('B2C_DOMAIN'),        // contoso.ciamlogin.com  ✅
  tenantId: get('B2C_TENANT_ID'),   // GUID                     ✅
  clientId: get('B2C_CLIENT_ID'),
  scheme: Constants.expoConfig?.scheme as string,
  scopes: ['openid', 'profile', 'offline_access', 'api://22222222-2222-2222-2222-222222222222/user_impersonation'],
};
