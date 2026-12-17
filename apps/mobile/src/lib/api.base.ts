import Constants from 'expo-constants';

function strip(s: string) { return s.replace(/\/+$/, ''); }

export function resolveApiBase(): string {
  const extraBase =
    ((Constants as any).expoConfig?.extra?.apiBase ||
      (Constants as any).manifest2?.extra?.expoClient?.extra?.apiBase ||
      (Constants as any).manifest?.extra?.apiBase ||
      '').toString();
  if (extraBase) return strip(extraBase);

  // 1) Respect explicit env if it's not localhost
  const env =
    (process.env.EXPO_PUBLIC_API_BASE ||
      (global as any).EXPO_PUBLIC_API_BASE ||
      '').toString();
  if (env && !/localhost|127\.0\.0\.1/i.test(env)) return strip(env);

  // 2) Derive from Metro host (works on device)
  const hostUri =
    (Constants as any).expoConfig?.hostUri ||
    (Constants as any).manifest?.debuggerHost || // SDK <49
    (Constants as any).manifest2?.extra?.expoClient?.hostUri ||
    '';

  if (hostUri) {
    const host = hostUri.split(':')[0]; // e.g. "192.168.1.23"
    return `http://${host}:7071/api`;
  }

  // 3) Last resort: local dev default (simulator)
  return 'http://127.0.0.1:7071/api';
}
