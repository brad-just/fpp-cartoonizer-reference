import 'react-native-gesture-handler';
import * as React from 'react';
import { Slot, useRouter } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StyleSheet, View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import Constants from 'expo-constants';
import { CartProvider, useCartBoot } from '@shared/stores/cart';
import { OrdersProvider } from '@shared/stores/orders';
import { onForcedSignOut } from '@shared/lib/authEvents';
import { ensureGuestSession, acceptCookiesConsent, getCookiesConsentStatus, type CookieConsentCategories } from '@shared/lib/session';
import { WebAppShell } from '@web/components/WebAppShell';
import { WebPaymentProvider } from '@web/components/WebPaymentProvider';
import { Colors } from '@shared/ui/colors';

const queryClient = new QueryClient();
const COOKIE_PREFERENCES_KEY = 'fpp-cookie-preferences';
const COOKIE_PREFERENCES_VERSION_KEY = 'version';
const DEFAULT_COOKIE_CATEGORIES: CookieConsentCategories = {
  essential: true,
  marketing: false,
  analytics: false,
};

type StoredCookiePreferences = {
  categories: CookieConsentCategories;
  version?: string;
};

const loadCookiePreferences = (): StoredCookiePreferences | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_PREFERENCES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if ('categories' in parsed && parsed.categories && typeof parsed.categories === 'object') {
      const categories = parsed.categories as Partial<CookieConsentCategories>;
      return {
        categories: {
          essential: true,
          marketing: Boolean(categories.marketing),
          analytics: Boolean(categories.analytics),
        },
        version: typeof parsed[COOKIE_PREFERENCES_VERSION_KEY] === 'string'
          ? String(parsed[COOKIE_PREFERENCES_VERSION_KEY])
          : undefined,
      };
    }
    return {
      categories: {
        essential: true,
        marketing: Boolean((parsed as any).marketing),
        analytics: Boolean((parsed as any).analytics),
      },
    };
  } catch {
    return null;
  }
};

const storeCookiePreferences = (categories: CookieConsentCategories, version?: string | null) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      COOKIE_PREFERENCES_KEY,
      JSON.stringify({
        categories,
        ...(version ? { [COOKIE_PREFERENCES_VERSION_KEY]: version } : {}),
      })
    );
  } catch {
    // ignore storage failures
  }
};

const ensureGoogleTags = (categories: CookieConsentCategories | null) => {
  if (typeof window === 'undefined') return;
  const w = window as any;
  if (!w.gtag) return; // gtag loaded in +html.tsx

  const marketingEnabled = Boolean(categories?.marketing);
  const analyticsEnabled = Boolean(categories?.analytics);

  // Update consent state based on user preferences
  w.gtag('consent', 'update', {
    'ad_storage': marketingEnabled ? 'granted' : 'denied',
    'ad_user_data': marketingEnabled ? 'granted' : 'denied',
    'ad_personalization': marketingEnabled ? 'granted' : 'denied',
    'analytics_storage': analyticsEnabled ? 'granted' : 'denied',
  });
};

function AuthRedirectListener() {
  const router = useRouter();
  React.useEffect(() => {
    return onForcedSignOut(() => router.replace('/profile'));
  }, [router]);
  return null;
}

export default function RootLayout() {
  const publishableKey =
    (Constants as any)?.expoConfig?.extra?.stripePublishableKey ||
    process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
    '';
  return (
    <GestureHandlerRootView style={styles.container}>
      <QueryClientProvider client={queryClient}>
        <OrdersProvider>
          <CartProvider>
            <CartHydrator />
            <SessionBootstrap />
            <AuthRedirectListener />
            <CookiesConsentOverlay />
            <WebPaymentProvider publishableKey={publishableKey}>
              <WebAppShell>
                <Slot />
              </WebAppShell>
            </WebPaymentProvider>
          </CartProvider>
        </OrdersProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

function CartHydrator() {
  const { ready, refresh } = useCartBoot();
  React.useEffect(() => {
    if (!ready) {
      refresh().catch(() => {});
    }
  }, [ready, refresh]);
  return null;
}

function SessionBootstrap() {
  React.useEffect(() => {
    ensureGuestSession().catch((err) => {
      console.warn('[session] ensureGuestSession failed', err?.message || err);
    });
  }, []);
  return null;
}

function CookiesConsentOverlay() {
  const [localConsent, setLocalConsent] = React.useState<CookieConsentCategories | null>(null);
  const [localConsentVersion, setLocalConsentVersion] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{
    id: string;
    title: string;
    version: string;
    acknowledgementText?: string;
    descriptionBlocks?: Array<{ type?: string; text?: string; items?: string[] }>;
    previewBullets?: string[];
  } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [mode, setMode] = React.useState<'banner' | 'configure'>('banner');
  const [selections, setSelections] = React.useState<CookieConsentCategories>(DEFAULT_COOKIE_CATEGORIES);

  const isAuthError = React.useCallback((err: any) => {
    const msg = String(err?.message || err || '');
    return msg.includes('401') || msg.includes('account_required');
  }, []);

  React.useEffect(() => {
    const stored = loadCookiePreferences();
    if (stored) {
      setSelections(stored.categories);
      setLocalConsent(stored.categories);
      setLocalConsentVersion(stored.version ?? null);
      ensureGoogleTags(stored.categories);
    }
  }, []);

  const loadStatus = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const applyStatus = (status: { document?: any; categories?: CookieConsentCategories | null }) => {
      setNotice(status.document ?? null);
      if (!localConsent && status.categories) {
        setSelections(status.categories);
      }
    };
    try {
      const status = await getCookiesConsentStatus();
      applyStatus(status);
    } catch (err: any) {
      if (isAuthError(err)) {
        try {
          await ensureGuestSession();
          const status = await getCookiesConsentStatus();
          applyStatus(status);
          return;
        } catch (retryErr: any) {
          if (!isAuthError(retryErr)) {
            setError(retryErr?.message || 'Unable to load cookie status.');
          }
          return;
        }
      }
      setError(err?.message || 'Unable to load cookie status.');
    } finally {
      setLoading(false);
    }
  }, [isAuthError, localConsent]);

  React.useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const submitConsent = React.useCallback(async (nextCategories: CookieConsentCategories) => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await acceptCookiesConsent(nextCategories);
      const resolvedCategories = res.categories ?? nextCategories;
      setLocalConsent(resolvedCategories);
      setLocalConsentVersion(notice?.version ?? null);
      setSelections(resolvedCategories);
      storeCookiePreferences(resolvedCategories, notice?.version ?? null);
      ensureGoogleTags(resolvedCategories);
    } catch (err: any) {
      setError(err?.message || 'Unable to save your preference. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }, [submitting]);

  const handleAcceptAll = React.useCallback(() => {
    submitConsent({ essential: true, marketing: true, analytics: true });
  }, [submitConsent]);

  const handleSavePreferences = React.useCallback(() => {
    submitConsent({ ...selections, essential: true });
  }, [submitConsent, selections]);

  const toggleSelection = React.useCallback((key: 'marketing' | 'analytics') => {
    setSelections((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const consentMatchesNotice =
    !notice?.version || !localConsentVersion || notice.version === localConsentVersion;
  if (localConsent && consentMatchesNotice) return null;
  if (loading && !error) return null;

  const subtitle =
    (notice?.descriptionBlocks || []).find((b) => b.type === 'paragraph' && b.text)?.text ||
    notice?.previewBullets?.[0] ||
    'We use essential cookies to run this site and improve your experience. Please accept to continue.';
  const title = notice?.title || 'We use cookies';
  const actionsDisabled = loading || submitting;

  return (
    <View style={styles.cookiesOverlayBackdrop} pointerEvents="auto">
      <View style={styles.cookiesOverlayCard}>
        <Text style={styles.cookiesTitle}>{title}</Text>
        <Text style={styles.cookiesSubtitle}>{subtitle}</Text>
        {error ? <Text style={styles.cookiesError}>{error}</Text> : null}
        {mode === 'configure' ? (
          <>
            <View style={styles.cookiesOptions}>
              <View style={styles.cookiesOptionRow}>
                <View style={[styles.cookiesCheckbox, styles.cookiesCheckboxChecked, styles.cookiesCheckboxDisabled]}>
                  <View style={styles.cookiesCheckboxTick} />
                </View>
                <View style={styles.cookiesOptionText}>
                  <Text style={styles.cookiesOptionLabel}>Essential</Text>
                  <Text style={styles.cookiesOptionHint}>Required for sign-in, carts, and checkout.</Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.cookiesOptionRow}
                onPress={() => toggleSelection('marketing')}
                disabled={actionsDisabled}
              >
                <View style={[styles.cookiesCheckbox, selections.marketing && styles.cookiesCheckboxChecked]}>
                  {selections.marketing ? <View style={styles.cookiesCheckboxTick} /> : null}
                </View>
                <View style={styles.cookiesOptionText}>
                  <Text style={styles.cookiesOptionLabel}>Marketing</Text>
                  <Text style={styles.cookiesOptionHint}>Helps us gage ad performance.</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cookiesOptionRow}
                onPress={() => toggleSelection('analytics')}
                disabled={actionsDisabled}
              >
                <View style={[styles.cookiesCheckbox, selections.analytics && styles.cookiesCheckboxChecked]}>
                  {selections.analytics ? <View style={styles.cookiesCheckboxTick} /> : null}
                </View>
                <View style={styles.cookiesOptionText}>
                  <Text style={styles.cookiesOptionLabel}>Analytics</Text>
                  <Text style={styles.cookiesOptionHint}>Helps us improve the product.</Text>
                </View>
              </TouchableOpacity>
            </View>
            <View style={styles.cookiesActions}>
              <TouchableOpacity
                style={[styles.cookiesPrimary, actionsDisabled && { opacity: 0.7 }]}
                onPress={handleSavePreferences}
                disabled={actionsDisabled}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.cookiesPrimaryText}>Save preferences</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.cookiesSecondary, actionsDisabled && { opacity: 0.7 }]}
                onPress={handleAcceptAll}
                disabled={actionsDisabled}
              >
                <Text style={styles.cookiesSecondaryText}>Accept all</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <View style={styles.cookiesActions}>
            <TouchableOpacity
              style={[styles.cookiesPrimary, actionsDisabled && { opacity: 0.7 }]}
              onPress={handleAcceptAll}
              disabled={actionsDisabled}
            >
              {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.cookiesPrimaryText}>Accept all</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.cookiesSecondary, actionsDisabled && { opacity: 0.7 }]}
              onPress={() => setMode('configure')}
              disabled={actionsDisabled}
            >
              <Text style={styles.cookiesSecondaryText}>Configure</Text>
            </TouchableOpacity>
          </View>
        )}
        {loading ? <ActivityIndicator color={Colors.primary} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  cookiesOverlayBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15,23,42,0.45)',
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: 20,
    zIndex: 1100,
  },
  cookiesOverlayCard: {
    width: '100%',
    maxWidth: 720,
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    gap: 10,
    shadowColor: '#0f172a',
    shadowOpacity: 0.15,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
  },
  cookiesTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text,
  },
  cookiesSubtitle: {
    color: Colors.dim,
    fontSize: 14,
    lineHeight: 20,
  },
  cookiesError: {
    color: Colors.error ?? '#b00020',
    fontWeight: '600',
    fontSize: 13,
  },
  cookiesPrimary: {
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    borderRadius: 999,
    alignItems: 'center',
    flexGrow: 1,
    minWidth: 160,
  },
  cookiesPrimaryText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  cookiesSecondary: {
    borderWidth: 1,
    borderColor: '#cbd5f5',
    paddingVertical: 12,
    borderRadius: 999,
    alignItems: 'center',
    flexGrow: 1,
    minWidth: 160,
  },
  cookiesSecondaryText: {
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 14,
  },
  cookiesActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'center',
  },
  cookiesOptions: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 12,
    gap: 12,
    backgroundColor: '#f8fafc',
  },
  cookiesOptionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  cookiesCheckbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#94a3b8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  cookiesCheckboxChecked: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  cookiesCheckboxDisabled: {
    borderColor: '#94a3b8',
    backgroundColor: '#e2e8f0',
  },
  cookiesCheckboxTick: {
    width: 8,
    height: 8,
    backgroundColor: '#fff',
    borderRadius: 2,
  },
  cookiesOptionText: {
    flex: 1,
    gap: 4,
  },
  cookiesOptionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  cookiesOptionHint: {
    fontSize: 12,
    color: Colors.dim,
    lineHeight: 16,
  },
});
