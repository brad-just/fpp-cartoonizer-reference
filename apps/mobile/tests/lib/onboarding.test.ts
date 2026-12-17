jest.mock('expo-secure-store', () => {
  const memory = new Map<string, string>();
  return {
    __esModule: true,
    __memory: memory,
    getItemAsync: jest.fn(async (key: string) => memory.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      memory.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      memory.delete(key);
    }),
  };
});

const SecureStore = require('expo-secure-store') as {
  __memory: Map<string, string>;
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
};

import { hasCompletedOnboarding, markOnboardingComplete } from '@/lib/onboarding';

describe('onboarding helpers', () => {
  beforeEach(() => {
    SecureStore.__memory.clear();
    SecureStore.getItemAsync.mockClear();
    SecureStore.setItemAsync.mockClear();
    SecureStore.deleteItemAsync.mockClear();
  });

  it('defaults to incomplete', async () => {
    await expect(hasCompletedOnboarding()).resolves.toBe(false);
  });

  it('marks onboarding complete and persists flag', async () => {
    await markOnboardingComplete();
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('onboarding_complete_v1', '1');
    await expect(hasCompletedOnboarding()).resolves.toBe(true);
  });
});
