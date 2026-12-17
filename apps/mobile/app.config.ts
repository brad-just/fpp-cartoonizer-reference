import type { ConfigContext, ExpoConfig } from 'expo/config';
import baseConfig from './app.json';

type ApiEnv = 'local' | 'dev' | 'test' | 'prod';

type AppVariant = 'test' | 'prod';

const { expo } = baseConfig as { expo: ExpoConfig };

const BRANDING: Record<
  AppVariant,
  { name: string; iosBundleIdentifier: string; androidPackage: string }
> = {
  test: {
    name: 'Furrywise Test',
    iosBundleIdentifier: 'com.example.cartoonizer.test',
    androidPackage: 'com.example.cartoonizer.test',
  },
  prod: {
    name: 'Furrywise',
    iosBundleIdentifier: 'com.example.cartoonizer',
    androidPackage: 'com.example.cartoonizer',
  },
};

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
  const resolved: ApiEnv = ENV_ALIAS[normalized] || 'dev';
  return { apiBase: API_BASES[resolved], apiEnv: resolved };
}

function resolveAppVariant(apiEnv: string): AppVariant {
  if (apiEnv === 'prod') {
    return 'prod';
  }
  return 'test';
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

export default (_ctx: ConfigContext): ExpoConfig => {
  const { apiBase, apiEnv } = resolveApi();
  const stripePublishableKey = resolveStripePublishableKey();
  const appVariant = resolveAppVariant(apiEnv);
  const branding = BRANDING[appVariant];
  return {
    ...expo,
    name: branding.name,
    ios: {
      ...(expo.ios || {}),
      bundleIdentifier: branding.iosBundleIdentifier,
    },
    android: {
      ...(expo.android || {}),
      package: branding.androidPackage,
    },
    extra: {
      ...expo.extra,
      apiBase,
      apiEnv,
      stripePublishableKey,
    },
  };
};
