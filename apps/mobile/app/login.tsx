import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'react-native';

import { signIn } from '@/lib/auth';
import { beginGuestSession } from '@/lib/session';
import { Colors } from '@/ui/colors';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = React.useState(false);

  const afterAuth = React.useCallback((_action: 'sign-in' | 'guest') => {
    router.replace('/(tabs)/pets');
  }, [router]);

  const startSignIn = React.useCallback(
    async (extra?: Record<string, string>) => {
      try {
        setLoading(true);
        await signIn(extra);
        await afterAuth('sign-in');
      } catch (e: any) {
        console.log('Sign-in failed', e?.message || String(e));
      } finally {
        setLoading(false);
      }
    },
    [afterAuth]
  );

  const startGuestSession = React.useCallback(async () => {
    try {
      setLoading(true);
      await beginGuestSession();
      await afterAuth('guest');
    } catch (err: any) {
      Alert.alert('Guest access failed', err?.message || 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [afterAuth]);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.content}>
        <Text style={styles.title}>Get Started</Text>

        {/* App icon preview */}
        <View style={styles.dogWrap}>
          <Image source={require('../assets/icon.jpg')} style={styles.dogImage} resizeMode="cover" />
        </View>

        {/* Primary actions */}
        <View style={[styles.row, { marginTop: 18 }]}>
          <TouchableOpacity
            style={[styles.cta, styles.blueBtn]}
            activeOpacity={0.9}
            onPress={() => startSignIn()}
            disabled={loading}
          >
            <Text style={styles.ctaText}>Sign In</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.cta, styles.blueBtn]}
            activeOpacity={0.9}
            onPress={() => startSignIn()}
            disabled={loading}
          >
            <Text style={styles.ctaText}>Create Account</Text>
          </TouchableOpacity>
        </View>

        {/* Social row (neutral style)
        <View style={[styles.row, { marginTop: 16 }]}>
          <TouchableOpacity
            accessibilityLabel="Continue with Google"
            style={styles.socialBtn}
            activeOpacity={0.8}
            onPress={() => doSignIn({ idp: 'Google' })}
          >
            <Ionicons name="logo-google" size={22} color="#111827" />
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityLabel="Continue with Apple"
            style={styles.socialBtn}
            activeOpacity={0.8}
            onPress={() => Alert.alert('Coming soon', 'Sign in with Apple is not set up yet.')}
          >
            <Ionicons name="logo-apple" size={22} color="#111827" />
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityLabel="Continue with Facebook"
            style={styles.socialBtn}
            activeOpacity={0.8}
            onPress={() => Alert.alert('Coming soon', 'Sign in with Facebook is not set up yet.')}
          >
            <Ionicons name="logo-facebook" size={22} color="#111827" />
          </TouchableOpacity>
        </View> */}

        {/* Continue as Guest */}
        <TouchableOpacity style={{ marginTop: 22 }} disabled={loading} onPress={startGuestSession}>
          <Text style={styles.guestText}>Continue as Guest</Text>
        </TouchableOpacity>
      </View>

      {loading && (
        <View style={styles.loading}>
          <ActivityIndicator />
        </View>
      )}

    </View>
  );
}

const BLUE = Colors?.primary ?? '#2E6CF6';
const BG   = Colors?.bg ?? '#F8FAFF';
const TEXT = Colors?.text ?? '#0F172A';

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BG },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center', // centers vertically
    paddingHorizontal: 18,
    gap: 8,
  },

  title: {
    fontSize: 28,
    fontWeight: '800',
    color: TEXT,
    textAlign: 'center',
    marginBottom: 6,
  },

  dogWrap: { alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  dogImage: {
    width: 200,
    height: 200,
    borderRadius: 40,
    borderWidth: 3,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, width: '100%' },

  cta: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  blueBtn: { backgroundColor: BLUE },
  ctaText: { color: '#fff', fontWeight: '800', fontSize: 16 },

  // Neutral social buttons (no orange)
  socialBtn: {
    width: 56,
    height: 46,
    borderRadius: 10,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#D1D5DB',
  },

  guestText: { textAlign: 'center', color: '#1F2937', textDecorationLine: 'underline', fontWeight: '600' },

  loading: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  consentBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 20,
  },
  consentCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 20,
    gap: 12,
  },
  consentTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: TEXT,
  },
  consentSubtitle: {
    color: '#4B5563',
    fontSize: 14,
  },
  consentState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  consentStateText: {
    color: Colors.dim,
    fontSize: 13,
  },
  consentActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 8,
  },
  consentBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  consentBtnText: {
    color: Colors.dim,
    fontWeight: '600',
  },
  consentBtnPrimary: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: Colors.primary,
  },
  consentBtnPrimaryText: {
    color: '#fff',
    fontWeight: '700',
  },
});
