import * as React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { ScreenHeader } from '@/ui/ScreenHeader';
import { Colors } from '@/ui/colors';
import { useOrders } from '@/stores/orders';
import { formatCurrency, formatDate } from '@/utils/formatters';
import { buildAuthHeaders } from '@/lib/session';
import { resolveApiBase } from '@/lib/api.base';

const API_BASE = resolveApiBase()?.replace(/\/+$/, '') || '';

const buildImagesUrl = (blobName: string, container?: string) => {
  if (!API_BASE || !blobName) return undefined;
  const params = new URLSearchParams();
  params.set('blob', blobName);
  if (container) params.set('container', container);
  return `${API_BASE}/images?${params.toString()}`;
};

function resolveLineItemImageUrl(item: any): string | undefined {
  if (!item) return undefined;
  if (Array.isArray(item.imageUrls) && item.imageUrls.length) {
    const first = item.imageUrls.find((url: any) => typeof url === 'string' && url.trim());
    if (first) return first.trim();
  }

  const blobName =
    (typeof item.imageBlobName === 'string' && item.imageBlobName) ||
    (Array.isArray(item.imageBlobNames)
      ? item.imageBlobNames.find((b: any) => typeof b === 'string' && b.trim())
      : undefined) ||
    (Array.isArray(item?.metadata?.mockupImageBlobNames)
      ? item.metadata.mockupImageBlobNames.find((b: any) => typeof b === 'string' && b.trim())
      : undefined);

  const container =
    (typeof item.imageContainer === 'string' && item.imageContainer) ||
    (typeof item?.metadata?.mockupImageContainer === 'string' && item.metadata.mockupImageContainer) ||
    undefined;

  if (blobName) {
    const url = buildImagesUrl(blobName, container);
    if (url) return url;
  }

  if (typeof item.previewUrl === 'string' && item.previewUrl.trim()) {
    return item.previewUrl.trim();
  }
  if (typeof item.assetUrl === 'string' && item.assetUrl.trim()) {
    return item.assetUrl.trim();
  }
  const meta = item.metadata || {};
  if (typeof meta.mockupPreviewUrl === 'string' && meta.mockupPreviewUrl.trim()) return meta.mockupPreviewUrl.trim();
  if (Array.isArray(meta.mockupImageUrls) && meta.mockupImageUrls.length) {
    const first = meta.mockupImageUrls.find((url: any) => typeof url === 'string' && url.trim());
    if (first) return first.trim();
  }
  return undefined;
}

function arrivalLabel(iso?: string) {
  if (!iso) return 'TBD';
  return formatDate(iso, { month: 'short', day: 'numeric' });
}

export default function OrderReceiptScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const { orders, getOrder, lastPlacedOrderId, openDetails, ready } = useOrders();
  const [sharing, setSharing] = React.useState(false);

  const explicitOrder = React.useMemo(() => {
    if (typeof params.orderId === 'string' && params.orderId.trim()) {
      return getOrder(params.orderId.trim()) ?? null;
    }
    return null;
  }, [params.orderId, getOrder]);

  const fallbackOrder = React.useMemo(() => {
    if (!lastPlacedOrderId) return orders[0] ?? null;
    return getOrder(lastPlacedOrderId) ?? orders[0] ?? null;
  }, [orders, lastPlacedOrderId, getOrder]);

  const order = explicitOrder ?? fallbackOrder;

  React.useEffect(() => {
    if (!order && ready) {
      // If user arrived directly without orders, go back to shop after a moment
      const timer = setTimeout(() => router.replace('/(tabs)/pets'), 1200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [order, ready, router]);

  if (!order) {
    if (!ready) {
      return (
        <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}> 
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={[styles.emptyMessage, { marginTop: 16 }]}>Loading your latest order…</Text>
        </View>
      );
    }
    return (
      <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}> 
        <Text style={styles.emptyTitle}>Order not found</Text>
        <Text style={styles.emptyMessage}>We couldn’t find a recent order. Head back to the shop and try again.</Text>
        <TouchableOpacity style={styles.primaryButton} onPress={() => router.replace('/(tabs)/pets')}>
          <Text style={styles.primaryButtonText}>Back to My Pets</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const arrival = arrivalLabel(order.estimatedDelivery);
  const isShipped =
    (order.status && order.status.toLowerCase() === 'shipped') ||
    (order.latestShipment?.status && order.latestShipment.status.toLowerCase() === 'shipped');

  const handleTrackOrder = () => {
    openDetails(order.id);
  };

  const handleShare = React.useCallback(async () => {
    if (!order || sharing) return;

    const candidate = order.lineItems.find((item) => resolveLineItemImageUrl(item));
    const shareUrl = candidate ? resolveLineItemImageUrl(candidate) : undefined;

    if (!shareUrl) {
      Alert.alert('Nothing to share', 'We could not find a mockup image for this order yet.');
      return;
    }

    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
        return;
      }

      setSharing(true);

      const lower = shareUrl.toLowerCase();
      const ext = lower.includes('.png') ? '.png' : lower.includes('.jpg') || lower.includes('.jpeg') ? '.jpg' : '.png';
      const suggestedName = candidate?.title || 'pet-order';
      const safeName = suggestedName.replace(/[^a-z0-9-_]+/gi, '_');
      const outfile = new File(Paths.cache, `${safeName}_${Date.now()}${ext}`);
      const headers = await buildAuthHeaders();
      const downloaded = await LegacyFileSystem.downloadAsync(String(shareUrl), outfile.uri, { headers });

      await Sharing.shareAsync(downloaded.uri, {
        mimeType: ext === '.png' ? 'image/png' : 'image/jpeg',
        dialogTitle: suggestedName ? `Share ${suggestedName}` : 'Share order mockup',
      });
    } catch (err: any) {
      Alert.alert('Share failed', err?.message || String(err));
    } finally {
      setSharing(false);
    }
  }, [order, sharing]);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Order Receipt" onBack={() => router.replace('/(tabs)/pets')} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <View style={styles.celebrateIcon}>
            <Ionicons name="sparkles" size={36} color={Colors.primary} />
          </View>
          <Text style={styles.heroTitle}>Order placed!</Text>
          <Text style={styles.heroSubtitle}>Order #{order.id}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Items</Text>
          {order.lineItems.map((item) => {
            const total = formatCurrency(item.unitPrice * item.qty);
            return (
              <View key={item.id} style={styles.itemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.itemMeta}>Qty {item.qty}</Text>
                </View>
                <Text style={styles.itemPrice}>{total}</Text>
              </View>
            );
          })}
          <View style={styles.itemRow}>
            <Text style={styles.summaryLabel}>Subtotal</Text>
            <Text style={styles.summaryValue}>{formatCurrency(order.totals.subtotal)}</Text>
          </View>
          <View style={styles.itemRow}>
            <Text style={styles.summaryLabel}>Shipping</Text>
            <Text style={styles.summaryValue}>{formatCurrency(order.totals.shipping)}</Text>
          </View>
          {order.totals.tax ? (
            <View style={styles.itemRow}>
              <Text style={styles.summaryLabel}>Tax</Text>
              <Text style={styles.summaryValue}>{formatCurrency(order.totals.tax)}</Text>
            </View>
          ) : null}
          <View style={[styles.itemRow, styles.totalRow]}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>{formatCurrency(order.totals.total)}</Text>
          </View>
          <View style={styles.arrivalRow}>
            <Ionicons name="calendar" size={18} color={Colors.primary} />
            <Text style={styles.arrivalText}>Estimated Arrival: {arrival}</Text>
          </View>
        </View>

        {isShipped ? (
          <TouchableOpacity style={styles.primaryButton} onPress={handleTrackOrder}>
            <Text style={styles.primaryButtonText}>Track Order</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={[styles.secondaryButton, sharing && { opacity: 0.6 }]}
          onPress={() => void handleShare()}
          disabled={sharing}
        >
          <Text style={styles.secondaryButtonText}>{sharing ? 'Sharing…' : 'Share Image'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.homeButton}
          onPress={() => router.replace('/(tabs)/pets')}
          accessibilityRole="button"
        >
          <Ionicons name="home-outline" size={18} color={Colors.primary} style={styles.homeButtonIcon} />
          <Text style={styles.homeButtonText}>Return to My Pets</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  content: {
    padding: 20,
    gap: 16,
  },
  hero: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  celebrateIcon: {
    backgroundColor: '#fff4d6',
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.text,
  },
  heroSubtitle: {
    fontSize: 16,
    color: '#6B7280',
  },
  section: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 18,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.text,
  },
  itemMeta: {
    fontSize: 13,
    color: '#6B7280',
  },
  itemPrice: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.text,
  },
  summaryLabel: {
    fontSize: 14,
    color: '#6B7280',
  },
  summaryValue: {
    fontSize: 14,
    color: Colors.text,
    fontWeight: '600',
  },
  totalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    paddingTop: 12,
    marginTop: 4,
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  arrivalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  arrivalText: {
    fontSize: 14,
    color: Colors.text,
  },
  primaryButton: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  secondaryButton: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingVertical: 16,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 16,
  },
  homeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 8,
  },
  homeButtonIcon: {
    marginRight: 4,
  },
  homeButtonText: {
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 16,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 8,
  },
  emptyMessage: {
    fontSize: 14,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 16,
    maxWidth: 260,
  },
});
