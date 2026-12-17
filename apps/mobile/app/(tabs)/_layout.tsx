import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Slot, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';

import { resolveAuthState } from '@/lib/authState';
import { onForcedSignOut } from '@/lib/authEvents';

export default function TabsLayout() {
  const router = useRouter();
  const [ready, setReady] = React.useState(false);

  const runCheck = React.useCallback(() => {
    let cancelled = false;

    (async () => {
      const state = await resolveAuthState();
      if (cancelled) return;

      if (state === 'none') {
        setReady(false);
        router.replace('/login');
        return;
      }

      setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  useFocusEffect(runCheck);

  React.useEffect(() => {
    return onForcedSignOut(() => {
      setReady(false);
    });
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }

  return <Slot />;
}
