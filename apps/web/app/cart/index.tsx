import * as React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useCart } from '@shared/stores/cart';
import { Colors } from '@shared/ui/colors';
import { RemoteImage } from '@web/ui/RemoteImage';
import { cancelDraftOrder } from '@shared/lib/ordersApi';

const money = (cents?: number | null) => `$${(((cents ?? 0) as number) / 100).toFixed(2)}`;

type CartItem = ReturnType<typeof useCart>['items'][number];

export default function CartWebScreen() {
  const router = useRouter();
  const { items, remove, totals, lockedOrderId, refresh } = useCart();
  const [cancelling, setCancelling] = React.useState(false);
  const { width } = useWindowDimensions();
  const isNarrow = width < 900;

  const handleCancelDraft = React.useCallback(async () => {
    if (!lockedOrderId) return;
    try {
      setCancelling(true);
      await cancelDraftOrder({ orderId: lockedOrderId });
      await refresh().catch(() => {});
    } catch (err: any) {
      Alert.alert('Cancel failed', err?.message || 'Please try again.');
    } finally {
      setCancelling(false);
    }
  }, [lockedOrderId, refresh]);
  const summary = totals();
  const subtotal = summary.subtotal;
  const shipping = summary.shipping ?? 0;
  const tax = summary.tax ?? 0;
  const discount = summary.discount ?? 0;
  const total = summary.total ?? subtotal;
  const hasCharges = shipping > 0 || tax > 0 || discount > 0;

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Your Cart</Text>
      <View style={[styles.layout, isNarrow && styles.layoutNarrow]}>
        <View style={[styles.itemsColumn, isNarrow && styles.itemsColumnNarrow]}>
          {items.length === 0 ? (
            <EmptyState onGoStore={() => router.push('/store')} />
          ) : (
            <ScrollView contentContainerStyle={styles.itemsContent}>
              {items.map((item, index) => (
                <CartRow
                  key={item.id}
                  item={item}
                  onRemove={() => remove(item.id)}
                  isLast={index === items.length - 1}
                />
              ))}
            </ScrollView>
          )}
        </View>
        <View style={[styles.summaryColumn, isNarrow && styles.summaryColumnNarrow]}>
          <Text style={styles.sectionTitle}>Summary</Text>
          <SummaryRow label="Subtotal" value={money(subtotal)} />
          {hasCharges ? (
            <>
              <SummaryRow label="Shipping" value={money(shipping)} />
              <SummaryRow label="Tax" value={money(tax)} />
              {discount > 0 ? <SummaryRow label="Discount" value={`- ${money(discount)}`} /> : null}
              <View style={styles.divider} />
            </>
          ) : (
            <Text style={styles.hint}>Shipping & tax are calculated after you confirm your address.</Text>
          )}
          <SummaryRow label={hasCharges ? 'Total' : 'Est. Total'} value={money(hasCharges ? total : subtotal)} bold />
          {lockedOrderId ? (
            <Text style={styles.locked}>
              Checkout in progress for order {lockedOrderId}. Finish payment or cancel before editing the cart.
            </Text>
          ) : null}
          <TouchableOpacity
            style={[styles.primaryBtn, items.length === 0 && { opacity: 0.5 }]}
            disabled={!items.length}
            onPress={() => router.push('/checkout')}
          >
            <Text style={styles.primaryBtnText}>Proceed to Checkout</Text>
          </TouchableOpacity>
          {lockedOrderId ? (
            <TouchableOpacity
              style={[styles.cancelPrimary, cancelling && { opacity: 0.6 }]}
              disabled={cancelling}
              onPress={handleCancelDraft}
            >
              <Text style={styles.cancelPrimaryText}>{cancelling ? 'Cancelling…' : 'Cancel checkout'}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.push('/store')}>
            <Text style={styles.secondaryBtnText}>Continue shopping</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function CartRow({ item, onRemove, isLast }: { item: CartItem; onRemove: () => void; isLast: boolean }) {
  const thumb = (item as any).assetUrl || (item as any).metadata?.sourceAssetUrl;
  return (
    <View style={[styles.row, !isLast && styles.rowSpacing]}>
      <View style={styles.rowImageWrap}>
        {thumb ? (
          <RemoteImage source={{ uri: thumb }} style={styles.rowImage} contentFit="cover" />
        ) : (
          <View style={[styles.rowImage, styles.rowImagePlaceholder]}>
            <Text style={{ fontSize: 32 }}>🐾</Text>
          </View>
        )}
      </View>
      <View style={styles.rowDetails}>
        <Text style={styles.rowTitle}>{item.title}</Text>
        <Text style={styles.rowSub}>{money(item.price)} × {item.qty ?? 1}</Text>
      </View>
      <TouchableOpacity onPress={onRemove} style={styles.removeBtn}>
        <Text style={styles.removeText}>Remove</Text>
      </TouchableOpacity>
    </View>
  );
}

function SummaryRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, bold && styles.summaryBold]}>{label}</Text>
      <Text style={[styles.summaryValue, bold && styles.summaryBold]}>{value}</Text>
    </View>
  );
}

function EmptyState({ onGoStore }: { onGoStore: () => void }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>Your cart is empty</Text>
      <Text style={styles.emptyText}>Add customized merch to see it here.</Text>
      <TouchableOpacity style={styles.secondaryBtn} onPress={onGoStore}>
        <Text style={styles.secondaryBtnText}>Go to Store</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingBottom: 48,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
  },
  layout: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -12,
    marginTop: 24,
  },
  layoutNarrow: {
    flexDirection: 'column',
    marginHorizontal: 0,
    gap: 12,
  },
  itemsColumn: {
    flex: 1,
    minWidth: 320,
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    maxHeight: 600,
    marginHorizontal: 12,
    marginBottom: 24,
  },
  itemsColumnNarrow: {
    width: '100%',
    minWidth: 0,
    maxHeight: undefined,
    marginHorizontal: 0,
  },
  itemsContent: {
    paddingBottom: 12,
  },
  summaryColumn: {
    width: 360,
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    marginHorizontal: 12,
    marginBottom: 24,
  },
  summaryColumnNarrow: {
    width: '100%',
    marginHorizontal: 0,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowSpacing: {
    marginBottom: 16,
  },
  rowImage: {
    width: 60,
    height: 60,
    borderRadius: 14,
  },
  rowImageWrap: {
    width: 72,
    height: 72,
    padding: 6,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 5,
  },
  rowDetails: {
    flex: 1,
    paddingLeft: 4,
  },
  rowImagePlaceholder: {
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  rowSub: {
    color: Colors.dim,
  },
  removeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  removeText: {
    color: '#ef4444',
    fontWeight: '600',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  summaryLabel: {
    color: Colors.text,
  },
  summaryValue: {
    color: Colors.text,
    fontWeight: '600',
  },
  summaryBold: {
    fontWeight: '800',
  },
  divider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 4,
  },
  hint: {
    color: Colors.dim,
    fontSize: 13,
  },
  locked: {
    color: Colors.dim,
    fontSize: 13,
  },
  primaryBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    marginTop: 16,
  },
  primaryBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
  cancelPrimary: {
    backgroundColor: '#FF8C42',
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    marginTop: 12,
  },
  cancelPrimaryText: {
    color: '#fff',
    fontWeight: '700',
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  secondaryBtnText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  empty: {
    alignItems: 'center',
    padding: 32,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  emptyText: {
    color: Colors.dim,
    marginBottom: 12,
  },
});
