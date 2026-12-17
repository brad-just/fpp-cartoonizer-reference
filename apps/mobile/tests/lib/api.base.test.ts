import Constants from 'expo-constants';
import { resolveApiBase } from '@/lib/api.base';

const resetEnv = () => {
  delete (global as any).EXPO_PUBLIC_API_BASE;
  delete process.env.EXPO_PUBLIC_API_BASE;
  Object.assign(Constants, { expoConfig: {}, manifest: {}, manifest2: {} });
};

describe('resolveApiBase', () => {
  afterEach(() => {
    resetEnv();
  });

  it('prefers a non-localhost explicit env var', () => {
    process.env.EXPO_PUBLIC_API_BASE = 'https://demo.example.com//';
    expect(resolveApiBase()).toBe('https://demo.example.com');
  });

  it('ignores localhost env override and falls back to hostUri', () => {
    process.env.EXPO_PUBLIC_API_BASE = 'http://localhost:9999';
    (Constants as any).expoConfig.hostUri = '192.168.1.8:19000';
    expect(resolveApiBase()).toBe('http://192.168.1.8:7071/api');
  });

  it('derives host from manifest debugger host', () => {
    (Constants as any).manifest = { debuggerHost: '10.0.0.5:8081' };
    expect(resolveApiBase()).toBe('http://10.0.0.5:7071/api');
  });

  it('falls back to loopback when nothing else is set', () => {
    expect(resolveApiBase()).toBe('http://127.0.0.1:7071/api');
  });
});
