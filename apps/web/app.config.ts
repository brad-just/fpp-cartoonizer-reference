import type { ExpoConfig, ConfigContext } from 'expo/config';

type ApiEnv = 'local' | 'dev' | 'test' | 'prod';

const DEFAULT_B2C_EXTRA = {
  B2C_TENANT: 'contoso.onmicrosoft.com',
  B2C_TENANT_ID: '00000000-0000-0000-0000-000000000000',
  B2C_DOMAIN: 'contoso.ciamlogin.com',
  B2C_POLICY: 'B2C_1_susi',
  B2C_CLIENT_ID: '11111111-1111-1111-1111-111111111111',
} as const;
type B2CExtraKey = keyof typeof DEFAULT_B2C_EXTRA;

const API_BASES: Record<ApiEnv, string> = {
  local: process.env.EXPO_PUBLIC_LOCAL_API_BASE || 'http://127.0.0.1:7071/api',
  dev: 'https://func-petapp-dev.example.invalid/api',
  test: 'https://func-petapp-test.example.invalid/api',
  prod: 'https://func-petapp-prod.example.invalid/api',
};

const ENV_ALIAS: Record<string, ApiEnv> = {
  local: 'local',
  localhost: 'local',
  dev: 'dev',
  development: 'dev',
  preview: 'test',
  test: 'test',
  staging: 'test',
  prod: 'prod',
  production: 'prod',
};

function resolveApi(): { apiBase: string; apiEnv: string } {
  const explicit = process.env.EXPO_PUBLIC_API_BASE || process.env.API_BASE;
  if (explicit?.trim()) {
    return { apiBase: explicit.trim(), apiEnv: 'custom' };
  }

  const envKey =
    process.env.EXPO_PUBLIC_API_ENV ||
    process.env.APP_ENV ||
    process.env.EAS_BUILD_PROFILE ||
    '';

  const normalized = envKey.trim().toLowerCase();
  const resolved: ApiEnv = ENV_ALIAS[normalized] || 'local';
  return { apiBase: API_BASES[resolved], apiEnv: resolved };
}

function resolveShareBase(): string {
  const explicit = process.env.EXPO_PUBLIC_SHARE_BASE || process.env.EXPO_PUBLIC_WEB_BASE || '';
  return explicit.trim();
}

function resolveStripePublishableKey(): string {
  const explicit =
    process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
    process.env.STRIPE_PUBLISHABLE_KEY ||
    '';
  const trimmed = explicit.trim();
  if (!trimmed) {
    throw new Error('EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY is not set. Provide it before building.');
  }
  return trimmed;
}

function resolveMockupFunctionUrl(): string {
  const explicit =
    process.env.EXPO_PUBLIC_MOCKUP_FUNCTION_URL ||
    process.env.MOCKUP_FUNCTION_URL ||
    '';
  return explicit.trim();
}

function resolveB2CExtras(existing?: Record<string, any>) {
  const source = existing ?? {};
  const resolved: Record<B2CExtraKey, string> = {
    B2C_TENANT: '',
    B2C_TENANT_ID: '',
    B2C_DOMAIN: '',
    B2C_POLICY: '',
    B2C_CLIENT_ID: '',
  };
  (Object.keys(DEFAULT_B2C_EXTRA) as B2CExtraKey[]).forEach((key) => {
    const envKey = `EXPO_PUBLIC_${key}`;
    const fromEnv = process.env[envKey] || process.env[key];
    const fromExtra = source?.[key];
    const value = typeof fromEnv === 'string' && fromEnv.trim().length
      ? fromEnv.trim()
      : typeof fromExtra === 'string' && fromExtra.trim().length
      ? fromExtra.trim()
      : DEFAULT_B2C_EXTRA[key];
    resolved[key] = value;
  });
  return resolved;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const { apiBase, apiEnv } = resolveApi();
  const shareBase = resolveShareBase();
  const stripePublishableKey = resolveStripePublishableKey();
  const mockupFunctionUrl = resolveMockupFunctionUrl();
  const b2cExtras = resolveB2CExtras(config.extra as Record<string, any> | undefined);
  return {
    ...config,
    name: config.name || 'Furrywise Web',
    slug: config.slug || 'furrywise-web',
    scheme: config.scheme || 'furrywise-web',
    owner: config.owner,
    version: config.version || '1.0.0',
    orientation: config.orientation || 'portrait',
    plugins: config.plugins || ['expo-router'],
    extra: {
      ...(config.extra || {}),
      ...b2cExtras,
      apiBase,
      apiEnv,
      shareBase,
      stripePublishableKey,
      mockupFunctionUrl,
    },
  };
};
