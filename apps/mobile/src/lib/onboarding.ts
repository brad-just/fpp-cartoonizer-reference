import * as SecureStore from 'expo-secure-store';

const ONBOARDING_FLAG_KEY = 'onboarding_complete_v1';

export async function hasCompletedOnboarding(): Promise<boolean> {
  const value = await SecureStore.getItemAsync(ONBOARDING_FLAG_KEY).catch(() => null);
  return value === '1';
}

export async function markOnboardingComplete(): Promise<void> {
  await SecureStore.setItemAsync(ONBOARDING_FLAG_KEY, '1').catch(() => {});
}
