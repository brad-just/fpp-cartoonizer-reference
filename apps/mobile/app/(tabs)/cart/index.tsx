// Cart screen — fixed price/qty mapping, working delete, and simplified totals.
import * as React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { ScreenFooter, FooterSpacer } from '@/ui/ScreenFooter';
import { useCart } from '@/stores/cart';
import { Colors } from '@/ui/colors';
import { RemoteImage } from '@/ui/RemoteImage';

type Item = {
  id: string;
  title: string;
  price: number;      // cents
  qty: number;
  assetUrl?: string;
  variant?: string;
  productId?: string;
  metadata?: Record<string, any>;
};

const money = (cents: number | null | undefined) =>
  `$${(((cents ?? 0) as number) / 100).toFixed(2)}`;

export default function CartScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ origin?: string }>();
  const { items, remove, totals, lockedOrderId } = useCart();

  const origin = Array.isArray(params.origin) ? params.origin[0] : params.origin;
  const data: Item[] = Array.isArray(items) ? (items as Item[]) : [];
  const summary = totals();
  const subtotal = summary.subtotal;
  const shipping = summary.shipping ?? 0;
  const tax = summary.tax ?? 0;
  const discount = summary.discount ?? 0;
  const total = summary.total ?? subtotal;
  const hasItemizedCharges = shipping > 0 || tax > 0 || discount > 0;
  const showBack = origin === 'store';

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Cart" onBack={showBack ? () => router.back() : undefined} />

      <View style={{ flex: 1, padding: 16 }}>
        {data.length === 0 ? (
          <EmptyState
            onGoToPets={() => router.push('/(tabs)/store')}
          />
        ) : (
          <FlatList
            data={data}
            keyExtractor={(it) => it.id}
            ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
            renderItem={({ item }) => {
              const thumbUri =
                (typeof item.assetUrl === 'string' && item.assetUrl) ||
                (typeof item.metadata?.sourceAssetUrl === 'string'
                  ? item.metadata?.sourceAssetUrl
                  : undefined);
              return (
                <View style={styles.itemRow}>
                  {thumbUri ? (
                    <RemoteImage
                      source={{ uri: thumbUri }}
                      style={styles.thumb}
                      imageStyle={styles.thumbImage}
                      showIndicator={false}
                    />
                  ) : (
                    <View style={styles.thumbPlaceholder}>
                      <Ionicons name="image-outline" size={20} color="#9CA3AF" />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>
                      {item.title}
                    </Text>
                    <Text style={styles.itemSub}>
                      {money(item.price)} × {item.qty ?? 1}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => remove(item.id)}
                    hitSlop={{ top: 8, left: 8, right: 8, bottom: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${item.title}`}
                  >
                    <Ionicons name="trash-outline" size={20} color="#9CA3AF" />
                  </TouchableOpacity>
                </View>
              );
            }}
          />
        )}

        {/* Simplified totals */}
        <View style={styles.totals}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Subtotal</Text>
            <Text style={styles.rowValue}>{money(subtotal)}</Text>
          </View>
          {hasItemizedCharges ? (
            <>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Shipping</Text>
                <Text style={styles.rowValue}>{money(shipping)}</Text>
              </View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Tax</Text>
                <Text style={styles.rowValue}>{money(tax)}</Text>
              </View>
              {discount > 0 ? (
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Discounts</Text>
                  <Text style={[styles.rowValue, { color: '#059669' }]}>- {money(discount)}</Text>
                </View>
              ) : null}
            </>
          ) : (
            <Text style={styles.totalsHint}>Subtotal excludes tax & shipping, which are calculated after you confirm your address at checkout.</Text>
          )}
          <View style={[styles.row, styles.rowDivider]}>
            <Text style={[styles.rowLabel, styles.rowBold]}>{hasItemizedCharges ? 'Total' : 'Est. Total'}</Text>
            <Text style={[styles.rowValue, styles.rowBold]}>{money(hasItemizedCharges ? total : subtotal)}</Text>
          </View>
          {lockedOrderId ? (
            <Text style={styles.lockedNote}>Checkout in progress for order {lockedOrderId}. Finish payment or cancel to make changes.</Text>
          ) : null}
        </View>

        <TouchableOpacity
          style={[styles.cta, data.length === 0 && { opacity: 0.5 }]}
          disabled={data.length === 0}
          onPress={() => router.push('/checkout')}
        >
          <Text style={styles.ctaText}>Proceed to Checkout</Text>
        </TouchableOpacity>
        <FooterSpacer />
      </View>
      <ScreenFooter />
    </View>
  );
}

function EmptyState({ onGoToPets }: { onGoToPets: () => void }) {
  return (
    <View style={styles.emptyWrap}>
      <View style={styles.emptyIconWrap}>
        <Ionicons name="cart-outline" size={72} color={Colors.primary} />
        <Ionicons name="paw-outline" size={34} color={Colors.primary} style={styles.emptyIconPaw} />
      </View>
      <Text style={styles.emptyTitle}>Your cart is empty</Text>
      <TouchableOpacity style={styles.emptyBtn} activeOpacity={0.9} onPress={onGoToPets}>
        <Text style={styles.emptyBtnLabel}>Go to Store</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg ?? '#F6FAFF' },

  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    backgroundColor: '#fff',
    borderRadius: 20,
    marginBottom: 20,
    gap: 16,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  emptyIconWrap: {
    width: 120,
    height: 120,
    borderRadius: 32,
    backgroundColor: '#E5F2FF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  emptyIconPaw: {
    position: 'absolute',
    top: 40,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1F2937',
  },
  emptyBtn: {
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 28,
    backgroundColor: '#fff',
  },
  emptyBtnLabel: {
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 16,
  },

  itemRow: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  thumb: { width: 48, height: 48, borderRadius: 8, backgroundColor: '#E5E7EB' },
  thumbImage: { borderRadius: 8 },
  thumbPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTitle: { fontWeight: '700', color: '#111827' },
  itemSub: { color: '#6B7280', marginTop: 2 },

  totals: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginTop: 16,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  rowLabel: { color: '#111827' },
  rowValue: { color: '#111827' },
  rowBold: { fontWeight: '800' },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E7EB', marginTop: 4, paddingTop: 12 },
  totalsHint: { fontSize: 12, color: '#6B7280', paddingVertical: 4 },
  lockedNote: { marginTop: 8, fontSize: 12, color: '#374151' },

  cta: {
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
