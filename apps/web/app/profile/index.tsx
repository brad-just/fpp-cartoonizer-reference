import * as React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useOrders } from '@shared/stores/orders';
import { Colors } from '@shared/ui/colors';
import { signOut, getUserAccessToken } from '@shared/lib/auth';
import { signInWeb } from '@web/lib/authWeb';
import { buildSavedAddresses } from '@shared/utils/addresses';
import { useLegalDocuments } from '@shared/hooks/useLegalDocuments';
import { isDocumentAccepted } from '@shared/lib/legalHelpers';
import { LegalDocumentModal } from '@web/components/LegalDocumentModal';

export default function ProfileWebScreen() {
  const router = useRouter();
  const {
    orders,
    setShippingSaved,
    refresh: refreshOrders,
    loadMore,
    loadingMore,
    hasMore,
    loading: ordersLoading,
    ready: ordersReady,
  } = useOrders();
  const visibleOrders = React.useMemo(() => orders.filter((o) => !!o.paymentIntentId), [orders]);
  const { documents: legalDocuments, loading: legalLoading, error: legalError } = useLegalDocuments();
  const filteredLegalDocs = React.useMemo(
    () => legalDocuments.filter((doc) => doc.id !== 'cookies-notice'),
    [legalDocuments]
  );
  const [signedIn, setSignedIn] = React.useState(false);
  const [authLoading, setAuthLoading] = React.useState(false);
  const [checking, setChecking] = React.useState(true);
  const [removingAddressId, setRemovingAddressId] = React.useState<string | null>(null);
  const [legalModalVisible, setLegalModalVisible] = React.useState(false);
  const [legalModalDoc, setLegalModalDoc] = React.useState<string | null>(null);
  const [addressLoadAttempts, setAddressLoadAttempts] = React.useState(0);

  const savedAddresses = React.useMemo(() => buildSavedAddresses(orders), [orders]);

  React.useEffect(() => {
    let active = true;
    getUserAccessToken()
      .then((token) => {
        if (active) setSignedIn(!!token);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRemoveAddress = React.useCallback(
    async (orderId: string) => {
      const confirmed = typeof window !== 'undefined' ? window.confirm('Remove this saved address?') : true;
      if (!confirmed) return;
      try {
        setRemovingAddressId(orderId);
        await setShippingSaved(orderId, false);
        await refreshOrders().catch(() => {});
      } catch (err: any) {
        Alert.alert('Failed to remove', err?.message || 'Please try again.');
      } finally {
        setRemovingAddressId(null);
      }
    },
    [setShippingSaved, refreshOrders]
  );

  const handleViewLegalDoc = React.useCallback(
    (docId?: string) => {
      const resolved = docId || filteredLegalDocs[0]?.id || null;
      if (!resolved) return;
      setLegalModalDoc(resolved);
      setLegalModalVisible(true);
    },
    [filteredLegalDocs]
  );

  const handleSignIn = React.useCallback(async () => {
    try {
      setAuthLoading(true);
      await signInWeb();
      setSignedIn(true);
    } catch (err: any) {
      Alert.alert('Sign-in failed', err?.message || 'Please try again.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleSignOut = React.useCallback(async () => {
    try {
      setAuthLoading(true);
      await signOut();
      setSignedIn(false);
    } catch (err: any) {
      Alert.alert('Sign-out failed', err?.message || 'Please try again.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // Best-effort auto-load more orders so saved addresses appear after refresh.
  React.useEffect(() => {
    if (!ordersReady) return;
    if (!hasMore) return;
    if (savedAddresses.length > 0) return;
    if (loadingMore) return;
    if (addressLoadAttempts >= 5) return;
    setAddressLoadAttempts((n) => n + 1);
    loadMore().catch(() => {});
  }, [ordersReady, hasMore, savedAddresses.length, loadingMore, loadMore, addressLoadAttempts]);

  return (
    <>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={styles.title}>Account</Text>
        <Text style={styles.subtitle}>Manage your recent orders and preferences.</Text>

        <View style={styles.authRow}>
          {checking ? (
            <ActivityIndicator color={Colors.primary} />
          ) : signedIn ? (
            <TouchableOpacity
              style={[styles.authBtn, styles.signOutBtn]}
              onPress={handleSignOut}
              disabled={authLoading}
            >
              <Text style={[styles.authBtnText, styles.signOutText]}>
                {authLoading ? 'Signing out…' : 'Sign out'}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.authBtn, styles.signInBtn]}
              onPress={handleSignIn}
              disabled={authLoading}
            >
              <Text style={[styles.authBtnText, styles.signInText]}>
                {authLoading ? 'Opening…' : 'Sign in / Create account'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent Orders</Text>
          {ordersLoading && !ordersReady ? (
            <View style={styles.ordersState}>
              <ActivityIndicator color={Colors.primary} />
              <Text style={[styles.dim, { marginTop: 8 }]}>Loading your orders…</Text>
            </View>
          ) : visibleOrders.length === 0 ? (
            <Text style={styles.dim}>You haven't placed any orders yet.</Text>
          ) : (
            <>
              {visibleOrders.map((order) => (
                <TouchableOpacity
                  key={order.id}
                  style={styles.orderRow}
                  onPress={() => router.push({ pathname: '/order-receipt', params: { orderId: order.id } })}
                >
                  <Text style={styles.orderId}>Order #{order.id}</Text>
                  <Text style={styles.orderStatus}>{order.status}</Text>
                </TouchableOpacity>
              ))}
              {hasMore ? (
                <TouchableOpacity
                  style={[styles.loadMoreBtn, loadingMore && { opacity: 0.6 }]}
                  onPress={() => loadMore()}
                  disabled={loadingMore}
                >
                  <Text style={styles.loadMoreText}>{loadingMore ? 'Loading…' : 'Load more orders'}</Text>
                </TouchableOpacity>
              ) : null}
            </>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Saved Addresses</Text>
          {savedAddresses.length ? (
            savedAddresses.map((addr) => (
              <View key={addr.orderId} style={styles.addressCard}>
                {addr.lines.map((line, idx) => (
                  <Text key={`${addr.orderId}_${idx}`} style={styles.addressLine}>
                    {line}
                  </Text>
                ))}
                <TouchableOpacity
                  style={[styles.addressRemove, removingAddressId === addr.orderId && { opacity: 0.6 }]}
                  onPress={() => handleRemoveAddress(addr.orderId)}
                  disabled={removingAddressId === addr.orderId}
                >
                  <Text style={styles.addressRemoveText}>
                    {removingAddressId === addr.orderId ? 'Removing…' : 'Remove'}
                  </Text>
                </TouchableOpacity>
              </View>
            ))
          ) : (
            <Text style={styles.dim}>Add a shipping address during checkout to save it here.</Text>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Legal</Text>
          {legalLoading ? (
            <View style={styles.legalState}>
              <ActivityIndicator color={Colors.primary} />
              <Text style={styles.dim}>Loading policies…</Text>
            </View>
          ) : legalError ? (
            <Text style={styles.dim}>{legalError}</Text>
          ) : filteredLegalDocs.length ? (
            filteredLegalDocs.map((doc) => {
              const accepted = isDocumentAccepted(doc);
              return (
                <View key={doc.id} style={styles.legalCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.legalTitle}>{doc.title}</Text>
                    <Text style={styles.legalMeta}>
                      Version {doc.version}
                      {doc.updatedAt ? ` • Updated ${doc.updatedAt}` : ''}
                    </Text>
                    <Text style={[styles.legalStatus, accepted ? styles.legalAccepted : styles.legalPending]}>
                      {accepted ? 'Accepted' : 'Not Accepted'}
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.legalViewBtn} onPress={() => handleViewLegalDoc(doc.id)}>
                    <Text style={styles.legalViewText}>View</Text>
                  </TouchableOpacity>
                </View>
              );
            })
          ) : (
            <Text style={styles.dim}>Legal policies will appear here.</Text>
          )}
        </View>
      </ScrollView>

      <LegalDocumentModal
        visible={legalModalVisible}
        documents={filteredLegalDocs}
        activeDocumentId={legalModalDoc}
        onSelectDocument={(id) => setLegalModalDoc(id)}
        onDismiss={() => setLegalModalVisible(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexGrow: 1,
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  } as any,
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
    marginBottom: 8,
  },
  subtitle: {
    color: Colors.dim,
    marginBottom: 16,
  },
  section: {
    marginTop: 16,
  },
  authRow: {
    marginTop: 8,
    marginBottom: 24,
  },
  authBtn: {
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 24,
    alignSelf: 'flex-start',
  },
  signInBtn: {
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  signOutBtn: {
    backgroundColor: Colors.primary,
  },
  authBtnText: {
    fontWeight: '700',
  },
  signInText: {
    color: Colors.primary,
  },
  signOutText: {
    color: '#fff',
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 12,
  },
  orderRow: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e7eb',
  },
  orderId: {
    fontWeight: '700',
    color: Colors.text,
  },
  orderStatus: {
    color: Colors.dim,
  },
  ordersState: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dim: {
    color: Colors.dim,
  },
  loadMoreBtn: {
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.primary,
    alignSelf: 'flex-start',
  },
  loadMoreText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  addressCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#f9fafb',
  },
  addressLine: {
    color: Colors.text,
    marginBottom: 4,
  },
  addressRemove: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
  },
  addressRemoveText: {
    color: '#dc2626',
    fontWeight: '700',
  },
  legalCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    backgroundColor: '#f9fafb',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  legalTitle: {
    fontWeight: '700',
    color: Colors.text,
  },
  legalMeta: {
    color: Colors.dim,
    marginTop: 2,
  },
  legalStatus: {
    marginTop: 4,
    fontWeight: '700',
  },
  legalAccepted: {
    color: '#047857',
  },
  legalPending: {
    color: Colors.dim,
  },
  legalViewBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.primary,
  },
  legalViewText: {
    color: '#fff',
    fontWeight: '700',
  },
  legalState: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
