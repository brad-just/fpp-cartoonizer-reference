// apps/mobile/app/index.tsx
import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';

import { resolveAuthState } from '@/lib/authState';
import { hasCompletedOnboarding } from '@/lib/onboarding';

export default function Index() {
  const router = useRouter();
  const [checking, setChecking] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const state = await resolveAuthState();
        if (cancelled) return;

        if (state === 'user' || state === 'guest') {
          router.replace('/(tabs)/pets');
          return;
        }

        const seen = await hasCompletedOnboarding();
        if (cancelled) return;

        router.replace(seen ? '/login' : '/onboarding');
      } catch (e) {
        console.error('[auth bootstrap] SecureStore error:', e);
        if (!cancelled) {
          router.replace('/login');        // fail-safe
        }
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  if (checking) {
    return <View style={{flex:1,justifyContent:'center',alignItems:'center'}}><ActivityIndicator/></View>;
  }
  return null; // router.replace already navigated
}
