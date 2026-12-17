// apps/mobile/app/(tabs)/profile/dev-tools.tsx
import * as React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useRouter } from 'expo-router';

import { ScreenHeader } from '@/ui/ScreenHeader';
import { Colors } from '@/ui/colors';
import { clearUserAuthTokens } from '@/lib/session';

export default function ProfileDevToolsScreen() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  const forceExpireToken = React.useCallback(async () => {
    setPending(true);
    try {
      await SecureStore.setItemAsync('access_token_expires_at', '1');
      await clearUserAuthTokens('refresh_failed');
      Alert.alert('Token flagged as expired', 'You should be redirected to the sign-in screen shortly.');
    } catch (err: any) {
      Alert.alert('Failed', err?.message || 'Unable to update SecureStore.');
    } finally {
      setPending(false);
    }
  }, []);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Dev Tools" onBack={() => router.back()} />
      <View style={styles.body}>
        {__DEV__ ? (
          <>
            <Text style={styles.description}>
              Use this screen to test auth flows. The button below marks the Microsoft Entra access token as
              expired by overwriting the stored expiry timestamp.
            </Text>
            <TouchableOpacity
              style={[styles.primaryBtn, pending && { opacity: 0.7 }]}
              onPress={forceExpireToken}
              disabled={pending}
            >
              <Text style={styles.primaryBtnText}>{pending ? 'Setting…' : 'Force Token Expiration'}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <Text style={styles.description}>Developer tools are only available in dev builds.</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  body: {
    flex: 1,
    padding: 20,
    gap: 16,
  },
  description: {
    color: Colors.text,
    fontSize: 15,
    lineHeight: 22,
  },
  primaryBtn: {
    marginTop: 8,
    backgroundColor: '#F97316',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFF7ED',
    fontWeight: '700',
    fontSize: 16,
  },
});
