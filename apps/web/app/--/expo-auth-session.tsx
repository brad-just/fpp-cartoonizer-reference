import * as React from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { useRootNavigationState, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Colors } from '@shared/ui/colors';

export default function ExpoAuthSessionRedirect() {
  const router = useRouter();
  const navState = useRootNavigationState();

  React.useEffect(() => {
    WebBrowser.maybeCompleteAuthSession();

    if (!navState?.key) return;

    // After AuthSession completes, send the user to their profile/home.
    const id = setTimeout(() => {
      try {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/profile');
        }
      } catch {
        // swallow navigation errors; user can retry via UI
      }
    }, 0);

    return () => clearTimeout(id);
  }, [router, navState?.key]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={Colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
});
