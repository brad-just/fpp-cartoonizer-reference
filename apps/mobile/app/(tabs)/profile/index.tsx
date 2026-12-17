// apps/mobile/app/(tabs)/profile/index.tsx
import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';

import { ScreenHeader } from '@/ui/ScreenHeader';
import { Colors } from '@/ui/colors';
import { signOut } from '@/lib/auth';
import { useOrders, type Order } from '@/stores/orders';
import { formatCurrency, formatDate } from '@/utils/formatters';
import * as petsApi from '@/lib/petsApi';
import { formatReturnStatus, getActiveReturn } from '@/utils/returns';
import { RemoteImage } from '@/ui/RemoteImage';
import { buildSavedAddresses } from '@/utils/addresses';
import { fetchSupportContact } from '@/lib/settingsApi';
import { useLegalDocuments } from '@/hooks/useLegalDocuments';
import { LegalDocumentModal } from '@/ui/LegalDocumentModal';
import { isDocumentAccepted } from '@/lib/legalHelpers';

function capitalizeStatus(status: string): string {
  const text = status?.replace?.(/[_-]/g, ' ') ?? 'processing';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Pet = Awaited<ReturnType<typeof petsApi.listPets>>['items'][number];

export default function ProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const {
    orders,
    openDetails,
    loading: ordersLoading,
    ready: ordersReady,
    refresh: refreshOrders,
    loadMore: loadMoreOrders,
    loadingMore: ordersLoadingMore,
    hasMore: ordersHasMore,
    setShippingSaved,
  } = useOrders();
  const [refreshing, setRefreshing] = React.useState(false);
  const [removingAddressId, setRemovingAddressId] = React.useState<string | null>(null);

  const { data: pets = [], isLoading: petsLoading } = useQuery({
    queryKey: ['pets'],
    queryFn: async () => {
      const { items } = await petsApi.listPets({ limit: 100 });
      return items;
    },
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (typeof params.orderId === 'string' && params.orderId.trim()) {
      openDetails(params.orderId.trim());
    }
  }, [params.orderId, openDetails]);

  const savedAddresses = React.useMemo(() => buildSavedAddresses(orders), [orders]);

  const {
    data: supportContact,
    isLoading: supportLoading,
    isError: supportError,
  } = useQuery({
    queryKey: ['support-contact'],
    queryFn: fetchSupportContact,
    staleTime: 5 * 60 * 1000,
  });

  const supportEmail = supportContact?.supportEmail ?? null;

  const {
    documents: legalDocuments,
    loading: legalLoading,
    error: legalError,
  } = useLegalDocuments();
  const filteredLegalDocs = React.useMemo(
    () => legalDocuments.filter((doc) => doc.id !== 'cookies-notice'),
    [legalDocuments]
  );
  const [legalModalVisible, setLegalModalVisible] = React.useState(false);
  const [legalModalDoc, setLegalModalDoc] = React.useState<string | null>(null);

  const handleSupportEmailPress = React.useCallback(async () => {
    if (!supportEmail) return;
    const mailto = `mailto:${supportEmail}`;
    try {
      const supported = await Linking.canOpenURL(mailto);
      if (!supported) {
        Alert.alert('Email unavailable', `Please email us at ${supportEmail}`);
        return;
      }
      await Linking.openURL(mailto);
    } catch (err: any) {
      Alert.alert('Email unavailable', err?.message || 'Please try again later.');
    }
  }, [supportEmail]);

  const handleViewLegalDoc = React.useCallback(
    (docId?: string) => {
      const resolved = docId || filteredLegalDocs[0]?.id || null;
      if (!resolved) {
        return;
      }
      setLegalModalDoc(resolved);
      setLegalModalVisible(true);
    },
    [filteredLegalDocs]
  );

  const handleRemoveAddress = React.useCallback(
    async (orderId: string) => {
      Alert.alert('Remove saved address?', 'Please confirm.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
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
        },
      ]);
    },
    [setShippingSaved, refreshOrders]
  );

  async function doLogout() {
    try {
      await signOut?.();
    } catch (e: any) {
      if (__DEV__) console.warn('signOut error:', e?.message || String(e));
    } finally {
      qc.clear();
      router.replace('/login');
    }
  }

  const scrollPaddingBottom = Math.max(insets.bottom + 24, 48);

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['pets'] }),
        refreshOrders(),
      ]);
    } catch (err) {
      if (__DEV__) console.warn('[profile] refresh failed', err);
    } finally {
      setRefreshing(false);
    }
  }, [qc, refreshOrders]);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="My Account" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: scrollPaddingBottom }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing && ordersReady}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
      >
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>My Pets</Text>
            <TouchableOpacity onPress={() => router.push('/(tabs)/pets')}>
              <Text style={styles.link}>See all</Text>
            </TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.petsRow}>
            {petsLoading ? (
              <View style={styles.petCardPlaceholder}>
                <ActivityIndicator color={Colors.primary} />
              </View>
            ) : pets.length ? (
              pets.map((pet, index) => (
                <PetCard
                  key={pet.id}
                  pet={pet}
                  priority={index < 2 ? 'high' : 'normal'}
                />
              ))
            ) : (
              <TouchableOpacity
                style={[styles.petCard, styles.addPetCard]}
                onPress={() => router.push('/(tabs)/pets')}
              >
                <Ionicons name="add" size={28} color={Colors.primary} />
                <Text style={styles.addPetText}>Add your first pet</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>

        <CollapsibleSection title="Order History" defaultExpanded>
          {ordersLoading && !ordersReady ? (
            <View style={styles.emptyState}>
              <ActivityIndicator color={Colors.primary} />
              <Text style={styles.emptyText}>Loading your orders…</Text>
            </View>
          ) : orders.some((o) => !!o.paymentIntentId) ? (
            orders
              .filter((order) => !!order.paymentIntentId)
              .map((order) => {
              const previewUri = order.lineItems.find((item) => item.imageUrl)?.imageUrl;
              const displayStatus = resolveOrderStatus(order);
              return (
                <TouchableOpacity
                  key={order.id}
                  style={styles.orderRow}
                  onPress={() => openDetails(order.id)}
                  activeOpacity={0.85}
                >
                  {previewUri ? (
                    <RemoteImage source={{ uri: previewUri }} style={styles.orderImage} contentFit="cover" />
                  ) : (
                    <View style={styles.orderIcon}>
                      <Ionicons name="cube" size={20} color={Colors.primary} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderTitle}>{order.lineItems[0]?.title ?? 'Custom Order'}</Text>
                    <Text style={styles.orderMeta}>Order #{order.id}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text style={[styles.orderStatus, { color: statusTint(displayStatus) }]}> 
                      {displayStatus}
                    </Text>
                    <Text style={styles.orderTotal}>{formatCurrency(order.totals.total)}</Text>
                    <Text style={styles.orderDate}>{formatDate(order.createdAt, { month: 'short', day: 'numeric' })}</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="trail-sign" size={28} color={Colors.primary} />
              <Text style={styles.emptyText}>No orders yet. Your purchases will show up here.</Text>
            </View>
          )}
          {orders.length > 0 && ordersHasMore ? (
            <TouchableOpacity
              style={[styles.loadMoreBtn, ordersLoadingMore && { opacity: 0.6 }]}
              onPress={loadMoreOrders}
              disabled={ordersLoadingMore}
            >
              <Text style={styles.loadMoreText}>{ordersLoadingMore ? 'Loading…' : 'Load more orders'}</Text>
            </TouchableOpacity>
          ) : null}
        </CollapsibleSection>

        <CollapsibleSection title="Saved Addresses">
          {savedAddresses.length ? (
            savedAddresses.map((addr) => (
              <View key={addr.orderId} style={styles.addressCard}>
                {addr.lines.map((line, idx) => (
                  <Text key={`${addr.orderId}_${idx}`} style={styles.addressLine}>
                    {line}
                  </Text>
                ))}
                <TouchableOpacity
                  style={styles.addressDeleteBtn}
                  onPress={() => handleRemoveAddress(addr.orderId)}
                  disabled={removingAddressId === addr.orderId}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Text style={styles.addressDeleteText}>
                    {removingAddressId === addr.orderId ? 'Removing…' : 'Remove'}
                  </Text>
                </TouchableOpacity>
              </View>
            ))
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="home-outline" size={28} color={Colors.primary} />
              <Text style={styles.emptyText}>Add a shipping address during checkout to save it here.</Text>
            </View>
          )}
        </CollapsibleSection>

        <CollapsibleSection title="Legal">
          {legalLoading ? (
            <View style={styles.legalState}>
              <ActivityIndicator color={Colors.primary} />
              <Text style={styles.legalStateText}>Loading policies…</Text>
            </View>
          ) : legalError ? (
            <View style={styles.legalState}>
              <Ionicons name="warning-outline" size={20} color={Colors.primary} />
              <Text style={styles.legalStateText}>{legalError}</Text>
            </View>
          ) : filteredLegalDocs.length ? (
            <View style={{ gap: 12 }}>
              {filteredLegalDocs.map((doc) => {
                const accepted = isDocumentAccepted(doc);
                return (
                  <View key={doc.id} style={styles.legalCard}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={styles.legalTitle}>{doc.title}</Text>
                      <Text style={styles.legalMeta}>
                        Version {doc.version}
                        {doc.updatedAt ? ` • Updated ${doc.updatedAt}` : ''}
                      </Text>
                      <Text
                        style={[
                          styles.legalStatus,
                          accepted ? styles.legalStatusAccepted : styles.legalStatusPending,
                        ]}
                      >
                        {accepted ? 'Accepted' : 'Not Accepted'}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.legalViewBtn}
                      onPress={() => handleViewLegalDoc(doc.id)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.legalViewText}>View</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.legalState}>
              <Ionicons name="shield-checkmark-outline" size={22} color={Colors.primary} />
              <Text style={styles.legalStateText}>Legal policies will appear here.</Text>
            </View>
          )}
        </CollapsibleSection>

        <CollapsibleSection title="Support">
          {supportLoading ? (
            <View style={styles.supportState}>
              <ActivityIndicator color={Colors.primary} />
              <Text style={styles.supportStateText}>Loading contact info…</Text>
            </View>
          ) : supportEmail ? (
            <TouchableOpacity
              style={styles.supportCard}
              onPress={handleSupportEmailPress}
              activeOpacity={0.85}
            >
              <View style={styles.supportIcon}>
                <Ionicons name="mail" size={20} color={Colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.supportTitle}>Need help or want to report an issue?</Text>
                <Text style={styles.supportEmail}>{supportEmail}</Text>
                <Text style={styles.supportHint}>Tap to start an email</Text>
              </View>
            </TouchableOpacity>
          ) : (
            <View style={styles.supportState}>
              <Ionicons name="help-circle-outline" size={24} color={Colors.primary} />
              <Text style={styles.supportStateText}>
                {supportError ? 'Support contact is unavailable right now.' : 'Support contact info is not available yet.'}
              </Text>
            </View>
          )}
        </CollapsibleSection>

        <TouchableOpacity style={styles.logoutBtn} activeOpacity={0.9} onPress={doLogout}>
          <Text style={styles.logoutText}>Log out</Text>
        </TouchableOpacity>

        {__DEV__ ? (
          <TouchableOpacity
            style={styles.devToolsBtn}
            activeOpacity={0.85}
            onPress={() => router.push('/(tabs)/profile/dev-tools')}
          >
            <Ionicons name="construct" size={18} color="#7C2D12" />
            <Text style={styles.devToolsText}>Developer Tools</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>

      <LegalDocumentModal
        visible={legalModalVisible}
        documents={filteredLegalDocs}
        activeDocumentId={legalModalDoc}
        onSelectDocument={(docId) => setLegalModalDoc(docId)}
        onDismiss={() => setLegalModalVisible(false)}
      />
    </View>
  );
}

function PetCard({ pet, priority = 'normal' }: { pet: Pet; priority?: 'low' | 'normal' | 'high' }) {
  const image = pet.thumbnailImageUrl || pet.assetUrl;
  return (
    <View style={styles.petCard}>
      {image ? (
        <RemoteImage
          source={{ uri: image }}
          style={styles.petImage}
          contentFit="cover"
          priority={priority}
        />
      ) : (
        <View style={[styles.petImage, styles.petPlaceholder]}>
          <Ionicons name="paw" size={28} color={Colors.primary} />
        </View>
      )}
      <Text style={styles.petName} numberOfLines={1}>
        {pet.name || 'Pet friend'}
      </Text>
    </View>
  );
}

function CollapsibleSection({
  title,
  children,
  defaultExpanded,
}: {
  title: string;
  children: React.ReactNode;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = React.useState(defaultExpanded ?? false);

  return (
    <View style={styles.section}>
      <TouchableOpacity
        onPress={() => setExpanded((prev) => !prev)}
        style={styles.sectionHeader}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <Text style={styles.sectionTitle}>{title}</Text>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={Colors.text} />
      </TouchableOpacity>
      {expanded ? <View style={{ gap: 12 }}>{children}</View> : null}
    </View>
  );
}

function statusTint(status: string | undefined): string {
  const normalized = status?.toLowerCase?.() ?? '';
  if (normalized.includes('return successful') || normalized.includes('return received')) return '#16A34A';
  if (normalized.includes('return')) return Colors.primary;
  if (normalized.includes('deliver')) return '#16A34A';
  if (normalized.includes('ship')) return '#16A34A';
  if (normalized.includes('hold')) return '#F59E0B';
  if (normalized.includes('cancel')) return '#DC2626';
  return Colors.primary;
}

function resolveOrderStatus(order: Order): string {
  const activeReturn = getActiveReturn(order.returns);
  if (activeReturn) {
    return formatReturnStatus(activeReturn.status);
  }
  return capitalizeStatus(order.status || 'processing');
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  content: { padding: 16, gap: 16 },
  section: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  link: {
    color: Colors.primary,
    fontWeight: '600',
  },
  petsRow: {
    gap: 12,
  },
  petCard: {
    width: 96,
    alignItems: 'center',
    gap: 8,
  },
  petCardPlaceholder: {
    width: 96,
    height: 96,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
  },
  addPetCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingVertical: 18,
    paddingHorizontal: 12,
  },
  addPetText: {
    marginTop: 8,
    color: Colors.primary,
    fontWeight: '600',
    textAlign: 'center',
  },
  petImage: {
    width: 96,
    height: 96,
    borderRadius: 20,
    backgroundColor: '#E5E7EB',
  },
  petPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  petName: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  legalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#F9FAFB',
  },
  legalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
  },
  legalMeta: {
    fontSize: 12,
    color: Colors.dim,
  },
  legalStatus: {
    fontSize: 12,
    fontWeight: '700',
  },
  legalStatusAccepted: {
    color: '#047857',
  },
  legalStatusPending: {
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
    alignItems: 'center',
    gap: 6,
  },
  legalStateText: {
    color: Colors.dim,
    textAlign: 'center',
    fontSize: 13,
  },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  orderImage: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    overflow: 'hidden',
  },
  orderIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.text,
  },
  orderMeta: {
    fontSize: 13,
    color: '#6B7280',
  },
  orderStatus: {
    fontSize: 13,
    fontWeight: '700',
  },
  orderTotal: {
    fontSize: 12,
    color: Colors.text,
    fontWeight: '600',
  },
  orderDate: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  emptyState: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  emptyText: {
    textAlign: 'center',
    color: '#6B7280',
  },
  addressCard: {
    borderRadius: 14,
    padding: 14,
    backgroundColor: '#F9FAFB',
    gap: 4,
  },
  addressLine: {
    fontSize: 13,
    color: Colors.text,
  },
  addressDeleteBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  addressDeleteText: {
    color: '#DC2626',
    fontWeight: '600',
    fontSize: 12,
  },
  logoutBtn: {
    marginTop: 12,
    backgroundColor: '#EF4444',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 22,
    alignItems: 'center',
  },
  logoutText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  devToolsBtn: {
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FDBA74',
    backgroundColor: '#FFFBEB',
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  devToolsText: {
    color: '#7C2D12',
    fontWeight: '700',
  },
  loadMoreBtn: {
    marginTop: 8,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: '#fff',
  },
  loadMoreText: {
    color: Colors.primary,
    fontWeight: '600',
  },
  supportCard: {
    borderRadius: 14,
    padding: 14,
    backgroundColor: '#F9FAFB',
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  supportIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
    marginBottom: 2,
  },
  supportEmail: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.primary,
  },
  supportHint: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  supportState: {
    alignItems: 'center',
    gap: 8,
  },
  supportStateText: {
    textAlign: 'center',
    color: '#6B7280',
  },
});
