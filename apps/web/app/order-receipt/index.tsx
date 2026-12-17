import * as React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  TextInput,
  useWindowDimensions,
  Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Colors } from '@shared/ui/colors';
import { useOrders, normalizeOrder } from '@shared/stores/orders';
import { formatCurrency, formatDate } from '@shared/utils/formatters';
import { RemoteImage } from '@web/ui/RemoteImage';
import { formatReturnStatus, getActiveReturn } from '@shared/utils/returns';
import { initiateReturn, getReturnUploadSas } from '@shared/lib/ordersApi';
import { getUserAccessToken } from '@shared/lib/auth';
import { signInWeb } from '@web/lib/authWeb';


export default function OrderReceiptWebScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const { orders, getOrder, lastPlacedOrderId, ready, upsertOrder } = useOrders();
  const [returnModalVisible, setReturnModalVisible] = React.useState(false);
  const [signedIn, setSignedIn] = React.useState(false);
  const [authLoading, setAuthLoading] = React.useState(false);
  const [checkingAuth, setCheckingAuth] = React.useState(true);
  const { width } = useWindowDimensions();
  const contentPadding = width < 768 ? 32 : 64;
  const maxContentWidth = Math.min(width - contentPadding, 1200);
  const isStacked = width < 1100;
  const spacing = 20;
  const sideWidth = 340;

  const explicitOrder = React.useMemo(() => {
    if (typeof params.orderId === 'string' && params.orderId.trim()) {
      return getOrder(params.orderId.trim()) ?? null;
    }
    return null;
  }, [params.orderId, getOrder]);

  const fallbackOrder = React.useMemo(() => {
    if (lastPlacedOrderId) return getOrder(lastPlacedOrderId) ?? null;
    return orders[0] ?? null;
  }, [orders, lastPlacedOrderId, getOrder]);

  const order = explicitOrder ?? fallbackOrder;

  React.useEffect(() => {
    let active = true;
    getUserAccessToken()
      .then((token) => {
        if (active) setSignedIn(Boolean(token));
      })
      .finally(() => {
        if (active) setCheckingAuth(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const arrival = order?.estimatedDelivery
    ? formatDate(order.estimatedDelivery, { month: 'short', day: 'numeric' })
    : order?.latestShipment?.estimatedDelivery
    ? formatDate(order.latestShipment.estimatedDelivery, { month: 'short', day: 'numeric' })
    : 'TBD';

  const shipping = order?.shippingAddress;
  const tracking = order?.latestShipment?.trackingUrl || order?.shipments?.find((s) => s?.trackingUrl)?.trackingUrl;
  const status = order?.status || order?.printfulStatus || 'Processing';
  const returns = order?.returns ?? [];
  const returnEligible = Boolean(order?.returnEligible);
  const returnWindowClosesAt = order?.returnWindowClosesAt;
  const latestReturn = getActiveReturn(returns);
  const statusLabel = latestReturn ? formatReturnStatus(latestReturn.status) : status;
  const isShipped =
    (typeof status === 'string' && status.toLowerCase() === 'shipped') ||
    (typeof order?.latestShipment?.status === 'string' && order.latestShipment.status.toLowerCase() === 'shipped');
  const isWindowClosed = Boolean(returnWindowClosesAt && new Date(returnWindowClosesAt).getTime() < Date.now());

  const lineItems = Array.isArray(order?.lineItems) ? order.lineItems : [];

  const handleTrack = React.useCallback(() => {
    if (tracking) {
      if (typeof window !== 'undefined') {
        window.open(tracking, '_blank', 'noopener,noreferrer');
      } else {
        router.push(tracking as any);
      }
    }
  }, [tracking, router]);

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

  if (!order) {
    if (!ready) {
      return (
        <View style={[styles.wrap, styles.centered]}>
          <ActivityIndicator color={Colors.primary} />
          <Text style={[styles.dim, { marginTop: 12 }]}>Loading your latest order…</Text>
        </View>
      );
    }
    return (
      <View style={[styles.wrap, styles.centered]}>
        <Text style={styles.title}>Order not found</Text>
        <Text style={styles.dim}>We couldn't find a recent order. Head back to the store to place one.</Text>
        <TouchableOpacity style={[styles.primary, { marginTop: 16 }]} onPress={() => router.replace('/store')}>
          <Text style={styles.primaryText}>Back to Store</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.wrap, { alignItems: 'center' }]}>
      <View style={[styles.hero, { width: '100%', maxWidth: maxContentWidth }]}>
        <Text style={styles.badge}>{statusLabel}</Text>
        <Text style={styles.title}>Order #{order.id}</Text>
        <Text style={styles.subtitle}>Thank you! Your order was placed successfully.</Text>
        <Text style={styles.arrival}>Estimated Arrival: {arrival}</Text>
      </View>

      {!signedIn && !checkingAuth ? (
        <View style={[styles.noticeCard, { width: '100%', maxWidth: maxContentWidth }]}>
          <Text style={styles.noticeText}>Please sign in or create an account to reference your order later.</Text>
          <TouchableOpacity
            style={[styles.noticeButton, authLoading && styles.noticeButtonDisabled]}
            onPress={handleSignIn}
            disabled={authLoading}
          >
            <Text style={styles.noticeButtonText}>{authLoading ? 'Opening…' : 'Sign in / Create account'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {isStacked ? (
        <View style={[styles.sectionColumn, { width: '100%', maxWidth: maxContentWidth }]}>
          <View
            style={[
              styles.section,
              styles.itemsSection,
              {
                width: '100%',
                maxWidth: maxContentWidth,
                minWidth: 0,
                marginBottom: spacing,
                alignSelf: 'center',
              },
            ]}
          >
            <Text style={styles.sectionTitle}>Items</Text>
            {lineItems.map((item) => {
              const price = formatCurrency(item.unitPrice * item.qty);
              const image =
                item.imageUrl ||
                item.previewUrl ||
                (Array.isArray(item.imageUrls) ? item.imageUrls[0] : undefined) ||
                (Array.isArray(item.metadata?.mockupImageUrls) ? item.metadata?.mockupImageUrls[0] : undefined) ||
                (Array.isArray(item.metadata?.mockupImageBlobNames)
                  ? item.metadata?.mockupImageBlobNames[0]
                  : undefined);
              return (
                <View key={item.id} style={styles.itemRow}>
                  {image ? (
                    <RemoteImage source={{ uri: image }} style={styles.itemImage} contentFit="cover" />
                  ) : (
                    <View style={[styles.itemImage, styles.itemPlaceholder]}>
                      <Text style={{ fontSize: 20 }}>🐾</Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                    <Text style={styles.itemMeta}>Qty {item.qty}</Text>
                  </View>
                  <Text style={styles.itemPrice}>{price}</Text>
                </View>
              );
            })}
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Subtotal</Text>
              <Text style={styles.summaryValue}>{formatCurrency(order.totals.subtotal)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Shipping</Text>
              <Text style={styles.summaryValue}>{formatCurrency(order.totals.shipping)}</Text>
            </View>
            {order.totals.tax ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Tax</Text>
                <Text style={styles.summaryValue}>{formatCurrency(order.totals.tax)}</Text>
              </View>
            ) : null}
            {order.totals.discount ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Discount</Text>
                <Text style={styles.summaryValue}>- {formatCurrency(order.totals.discount)}</Text>
              </View>
            ) : null}
            <View style={[styles.summaryRow, styles.totalRow]}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalValue}>{formatCurrency(order.totals.total)}</Text>
            </View>
          </View>

          <View
            style={[
              styles.section,
              styles.sideSection,
              {
                width: '100%',
                maxWidth: maxContentWidth,
                minWidth: 0,
                marginBottom: spacing,
                alignSelf: 'center',
              },
            ]}
          >
            <Text style={styles.sectionTitle}>Shipping</Text>
            {shipping ? (
              <>
                <Text style={styles.addressLine}>{shipping.name}</Text>
                <Text style={styles.addressLine}>{shipping.address1}</Text>
                {shipping.address2 ? <Text style={styles.addressLine}>{shipping.address2}</Text> : null}
                <Text style={styles.addressLine}>
                  {shipping.city}
                  {shipping.stateCode ? `, ${shipping.stateCode}` : ''} {shipping.zip}
                </Text>
                <Text style={styles.addressLine}>{shipping.countryCode}</Text>
                {shipping.phone ? <Text style={styles.addressLine}>Phone: {shipping.phone}</Text> : null}
                {shipping.email ? <Text style={styles.addressLine}>Email: {shipping.email}</Text> : null}
              </>
            ) : (
              <Text style={styles.dim}>No shipping details available.</Text>
            )}

            <View style={styles.divider} />

            <Text style={styles.sectionTitle}>Delivery</Text>
            <Text style={styles.addressLine}>Estimated arrival: {arrival}</Text>
            {tracking && isShipped ? (
              <View style={{ marginTop: 6, gap: 4 }}>
                <Text style={styles.addressLine}>Tracking link available:</Text>
                <TouchableOpacity style={styles.trackChip} onPress={handleTrack}>
                  <Text style={styles.trackChipText}>Open tracking</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            {order.latestShipment?.status ? (
              <Text style={styles.addressLine}>Status: {order.latestShipment.status}</Text>
            ) : null}
          </View>

          <View
            style={[
              styles.section,
              styles.sideSection,
              {
                width: '100%',
                maxWidth: maxContentWidth,
                minWidth: 0,
                alignSelf: 'center',
              },
            ]}
          >
            <Text style={styles.sectionTitle}>Returns</Text>
            {returns.length ? (
              returns.map((ret) => {
                const labelUrlRaw =
                  ret.label?.labelUrl ??
                  (ret.label as any)?.label_url ??
                  (ret.label as any)?.label_file ??
                  (ret.label as any)?.url ??
                  null;
                const labelUrl = typeof labelUrlRaw === 'string' ? labelUrlRaw.trim() : '';
                return (
                  <View key={ret.id} style={styles.returnCard}>
                    <Text style={styles.returnTitle}>{formatReturnStatus(ret.status)}</Text>
                    <Text style={styles.returnMeta}>Reason: {ret.reason}</Text>
                    <Text style={styles.returnMeta}>Requested {formatDate(ret.createdAt, { month: 'short', day: 'numeric' })}</Text>
                    {labelUrl ? (
                      <TouchableOpacity onPress={() => window?.open(labelUrl, '_blank', 'noopener,noreferrer')}>
                        <Text style={styles.returnLink}>Open return label</Text>
                      </TouchableOpacity>
                    ) : null}
                    {ret.status === 'label_created' ? (
                      <Text style={styles.returnMeta}>Print the label, pack your item, and drop it off with the carrier.</Text>
                    ) : null}
                    {ret.status === 'received' ? (
                      <Text style={styles.returnMeta}>We are inspecting your return before issuing a refund.</Text>
                    ) : null}
                    {ret.status === 'completed' ? (
                      <Text style={styles.returnMeta}>Return completed — refund issued.</Text>
                    ) : null}
                  </View>
                );
              })
            ) : (
              <>
                <Text style={styles.dim}>{isWindowClosed ? 'No returns requested.' : 'No returns requested yet.'}</Text>
                {returnWindowClosesAt ? (
                  <Text style={[styles.returnMeta, { marginTop: 6 }]}>
                    {isWindowClosed ? 'Return window closed' : 'Return window closes'}{' '}
                    {formatDate(returnWindowClosesAt, { month: 'short', day: 'numeric' })}.
                  </Text>
                ) : null}
              </>
            )}
            {returnEligible ? (
              <TouchableOpacity style={[styles.primary, { marginTop: 12 }]} onPress={() => setReturnModalVisible(true)}>
                <Text style={styles.primaryText}>Initiate Return</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : (
        <View
          style={[
            styles.sectionRow,
            {
              maxWidth: maxContentWidth,
              flexDirection: 'row',
              alignSelf: 'center',
              width: '100%',
              alignItems: 'stretch',
            },
          ]}
        >
          <View
            style={[
              styles.section,
              styles.sectionDesktop,
              styles.itemsSection,
              styles.sectionEqualDesktop,
              {
                flex: 1,
                minWidth: 360,
                marginRight: spacing,
              },
            ]}
          >
            <Text style={styles.sectionTitle}>Items</Text>
            {lineItems.map((item) => {
              const price = formatCurrency(item.unitPrice * item.qty);
              const image =
                item.imageUrl ||
                item.previewUrl ||
                (Array.isArray(item.imageUrls) ? item.imageUrls[0] : undefined) ||
                (Array.isArray(item.metadata?.mockupImageUrls) ? item.metadata?.mockupImageUrls[0] : undefined) ||
                (Array.isArray(item.metadata?.mockupImageBlobNames)
                  ? item.metadata?.mockupImageBlobNames[0]
                  : undefined);
              return (
                <View key={item.id} style={styles.itemRow}>
                  {image ? (
                    <RemoteImage source={{ uri: image }} style={styles.itemImage} contentFit="cover" />
                  ) : (
                    <View style={[styles.itemImage, styles.itemPlaceholder]}>
                      <Text style={{ fontSize: 20 }}>🐾</Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                    <Text style={styles.itemMeta}>Qty {item.qty}</Text>
                  </View>
                  <Text style={styles.itemPrice}>{price}</Text>
                </View>
              );
            })}
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Subtotal</Text>
              <Text style={styles.summaryValue}>{formatCurrency(order.totals.subtotal)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Shipping</Text>
              <Text style={styles.summaryValue}>{formatCurrency(order.totals.shipping)}</Text>
            </View>
            {order.totals.tax ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Tax</Text>
                <Text style={styles.summaryValue}>{formatCurrency(order.totals.tax)}</Text>
              </View>
            ) : null}
            {order.totals.discount ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Discount</Text>
                <Text style={styles.summaryValue}>- {formatCurrency(order.totals.discount)}</Text>
              </View>
            ) : null}
            <View style={[styles.summaryRow, styles.totalRow]}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalValue}>{formatCurrency(order.totals.total)}</Text>
            </View>
          </View>

          <View
            style={[
              styles.section,
              styles.sectionDesktop,
              styles.sideSection,
              styles.sectionEqualDesktop,
              {
                width: sideWidth,
                maxWidth: sideWidth,
                minWidth: 320,
                alignSelf: 'flex-start',
                marginRight: spacing,
              },
            ]}
          >
            <Text style={styles.sectionTitle}>Shipping</Text>
            {shipping ? (
              <>
                <Text style={styles.addressLine}>{shipping.name}</Text>
                <Text style={styles.addressLine}>{shipping.address1}</Text>
                {shipping.address2 ? <Text style={styles.addressLine}>{shipping.address2}</Text> : null}
                <Text style={styles.addressLine}>
                  {shipping.city}
                  {shipping.stateCode ? `, ${shipping.stateCode}` : ''} {shipping.zip}
                </Text>
                <Text style={styles.addressLine}>{shipping.countryCode}</Text>
                {shipping.phone ? <Text style={styles.addressLine}>Phone: {shipping.phone}</Text> : null}
                {shipping.email ? <Text style={styles.addressLine}>Email: {shipping.email}</Text> : null}
              </>
            ) : (
              <Text style={styles.dim}>No shipping details available.</Text>
            )}

            <View style={styles.divider} />

            <Text style={styles.sectionTitle}>Delivery</Text>
            <Text style={styles.addressLine}>Estimated arrival: {arrival}</Text>
            {tracking && isShipped ? (
              <View style={{ marginTop: 6, gap: 4 }}>
                <Text style={styles.addressLine}>Tracking link available:</Text>
                <TouchableOpacity style={styles.trackChip} onPress={handleTrack}>
                  <Text style={styles.trackChipText}>Open tracking</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            {order.latestShipment?.status ? (
              <Text style={styles.addressLine}>Status: {order.latestShipment.status}</Text>
            ) : null}
          </View>

          <View
            style={[
              styles.section,
              styles.sectionDesktop,
              styles.sideSection,
              styles.sectionEqualDesktop,
              {
                width: sideWidth,
                maxWidth: sideWidth,
                minWidth: 320,
                alignSelf: 'flex-start',
            },
          ]}
        >
            <Text style={styles.sectionTitle}>Returns</Text>
            {returns.length ? (
              returns.map((ret) => {
                const labelUrlRaw =
                  ret.label?.labelUrl ??
                  (ret.label as any)?.label_url ??
                  (ret.label as any)?.label_file ??
                  (ret.label as any)?.url ??
                  null;
                const labelUrl = typeof labelUrlRaw === 'string' ? labelUrlRaw.trim() : '';
                return (
                  <View key={ret.id} style={styles.returnCard}>
                    <Text style={styles.returnTitle}>{formatReturnStatus(ret.status)}</Text>
                    <Text style={styles.returnMeta}>Reason: {ret.reason}</Text>
                    <Text style={styles.returnMeta}>Requested {formatDate(ret.createdAt, { month: 'short', day: 'numeric' })}</Text>
                    {labelUrl ? (
                      <TouchableOpacity onPress={() => window?.open(labelUrl, '_blank', 'noopener,noreferrer')}>
                        <Text style={styles.returnLink}>Open return label</Text>
                      </TouchableOpacity>
                    ) : null}
                    {ret.status === 'label_created' ? (
                      <Text style={styles.returnMeta}>Print the label, pack your item, and drop it off with the carrier.</Text>
                    ) : null}
                    {ret.status === 'received' ? (
                      <Text style={styles.returnMeta}>We are inspecting your return before issuing a refund.</Text>
                    ) : null}
                    {ret.status === 'completed' ? (
                      <Text style={styles.returnMeta}>Return completed — refund issued.</Text>
                    ) : null}
                  </View>
                );
              })
            ) : (
              <>
                <Text style={styles.dim}>{isWindowClosed ? 'No returns requested.' : 'No returns requested yet.'}</Text>
                {returnWindowClosesAt ? (
                  <Text style={[styles.returnMeta, { marginTop: 6 }]}>
                    {isWindowClosed ? 'Return window closed' : 'Return window closes'}{' '}
                    {formatDate(returnWindowClosesAt, { month: 'short', day: 'numeric' })}.
                  </Text>
                ) : null}
              </>
            )}
            {returnEligible ? (
              <TouchableOpacity style={[styles.primary, { marginTop: 12 }]} onPress={() => setReturnModalVisible(true)}>
                <Text style={styles.primaryText}>Initiate Return</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}

      <View style={[styles.actionsRow, { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center' }]}>
        {tracking && isShipped ? (
          <TouchableOpacity style={styles.primary} onPress={handleTrack}>
            <Text style={styles.primaryText}>Track Order</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.secondary} onPress={() => router.replace('/store')}>
          <Text style={styles.secondaryText}>Back to Store</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={() => router.replace('/profile')}>
          <Text style={styles.secondaryText}>Back to Profile</Text>
        </TouchableOpacity>
      </View>

      {returnModalVisible ? (
        <ReturnModal
          order={order}
          onClose={() => setReturnModalVisible(false)}
          onSuccess={(updated, labelUrl) => {
            const normalized = normalizeOrder(updated);
            upsertOrder(normalized);
            setReturnModalVisible(false);
            if (labelUrl) {
              window?.open(labelUrl, '_blank', 'noopener,noreferrer');
            }
          }}
        />
      ) : null}
    </ScrollView>
  );
}

type ReturnAttachment = { id: string; file: File; blobName?: string; uploadedUrl?: string };

function ReturnModal({
  order,
  onClose,
  onSuccess,
}: {
  order: any;
  onClose(): void;
  onSuccess(updated: any, labelUrl?: string | null): void;
}) {
  const allowPartial = order.lineItems.length > 1;
  const { height } = useWindowDimensions();
  const sheetMaxHeight = Math.min(Math.max(360, height - 48), 780);
  const [reason, setReason] = React.useState<string>('The product is damaged');
  const [note, setNote] = React.useState('');
  const [attachments, setAttachments] = React.useState<ReturnAttachment[]>([]);
  const [quantities, setQuantities] = React.useState<Record<string, number>>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const remainingMap = React.useMemo(() => computeRemaining(order), [order]);

  React.useEffect(() => {
    const initial: Record<string, number> = {};
    for (const item of order.lineItems) {
      const remaining = remainingMap.get(item.id) ?? 0;
      initial[item.id] = allowPartial ? 0 : remaining;
    }
    setQuantities(initial);
  }, [order, remainingMap, allowPartial]);

  const handleAdjust = (lineItemId: string, delta: number) => {
    const max = remainingMap.get(lineItemId) ?? 0;
    const min = allowPartial ? 0 : max;
    setQuantities((prev) => {
      const next = { ...prev };
      const current = next[lineItemId] ?? 0;
      next[lineItemId] = Math.max(min, Math.min(max, current + delta));
      return next;
    });
  };

  const handleFiles = (files: FileList | null) => {
    if (!files) return;
    const existing = attachments.length;
    const selected = Array.from(files).slice(0, Math.max(0, 3 - existing));
    const mapped = selected.map((file) => ({
      id: `${Date.now()}_${file.name}_${Math.random().toString(36).slice(2, 6)}`,
      file,
    }));
    setAttachments((prev) => [...prev, ...mapped]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const uploadAttachments = async (items: ReturnAttachment[]) => {
    const uploaded: Array<{ blobName: string; url: string }> = [];
    for (let i = 0; i < items.length; i += 1) {
      const att = items[i];
      const requestedBlobName = att.file.name.replace(/\s+/g, '-').toLowerCase();
      const sas = await getReturnUploadSas(requestedBlobName, att.file.type || 'image/jpeg');
      const res = await fetch(sas.uploadUrl, {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': att.file.type || 'image/jpeg',
        },
        body: att.file,
      });
      if (!res.ok && res.status !== 201) {
        throw new Error(`Image upload failed (${res.status})`);
      }
      uploaded.push({ blobName: sas.blobName || requestedBlobName, url: sas.blobUrl });
    }
    return uploaded;
  };

  const submit = async () => {
    try {
      setError(null);
      const items = order.lineItems
        .map((item: any) => ({ lineItemId: item.id, quantity: quantities[item.id] ?? 0 }))
        .filter((item: any) => item.quantity > 0);
      if (!items.length) {
        setError('Select at least one item to return.');
        return;
      }
      if (attachments.length < 1 || attachments.length > 3) {
        setError('Please upload 1–3 photos of the product.');
        return;
      }
      setSubmitting(true);
      const uploaded = attachments.length ? await uploadAttachments(attachments) : [];
      const response = await initiateReturn(order.id, {
        reason,
        note: note.trim() || undefined,
        items,
        attachments: uploaded.length ? uploaded : undefined,
      });
      const updated = response.order ?? response;
      const responseReturn = (response as any)?.return;
      const labelUrlRaw =
        responseReturn?.label?.labelUrl ??
        responseReturn?.label?.label_url ??
        responseReturn?.label?.label_file ??
        responseReturn?.label?.url ??
        null;
      onSuccess(updated, typeof labelUrlRaw === 'string' ? labelUrlRaw.trim() : null);
    } catch (err: any) {
      setError(err?.message || 'Return failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.returnOverlay}>
      <View style={[styles.returnSheet, { maxHeight: sheetMaxHeight }]}>
        <ScrollView
          contentContainerStyle={styles.returnSheetContent}
          showsVerticalScrollIndicator
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.returnModalTitle}>Initiate Return</Text>
          <Text style={styles.returnHint}>Choose a reason, select items, and submit to generate a prepaid label.</Text>

          <View style={styles.returnSection}>
            <Text style={styles.returnLabel}>Reason</Text>
            {RETURN_REASONS.map((option) => {
              const selected = reason === option;
              return (
                <TouchableOpacity key={option} style={[styles.radioRow, selected && styles.radioRowSelected]} onPress={() => setReason(option)}>
                  <Text style={[styles.radioBullet, selected && styles.radioBulletSelected]}>{selected ? '●' : '○'}</Text>
                  <Text style={styles.radioText}>{option}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.returnSection}>
            <Text style={styles.returnLabel}>Items</Text>
            {order.lineItems.map((item: any) => {
              const remaining = remainingMap.get(item.id) ?? 0;
              const qty = quantities[item.id] ?? 0;
              const min = allowPartial ? 0 : remaining;
              const max = remaining;
              return (
                <View key={item.id} style={styles.returnItemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.returnItemTitle}>{item.title}</Text>
                    <Text style={styles.returnItemMeta}>Available: {remaining}</Text>
                  </View>
                  <View style={styles.stepper}>
                    <TouchableOpacity
                      onPress={() => handleAdjust(item.id, -1)}
                      disabled={qty <= min || remaining === 0}
                      style={[styles.stepperBtn, (qty <= min || remaining === 0) && styles.stepperBtnDisabled]}
                    >
                      <Text style={styles.stepperBtnText}>-</Text>
                    </TouchableOpacity>
                    <Text style={styles.stepperValue}>{qty}</Text>
                    <TouchableOpacity
                      onPress={() => handleAdjust(item.id, 1)}
                      disabled={qty >= max}
                      style={[styles.stepperBtn, qty >= max && styles.stepperBtnDisabled]}
                    >
                      <Text style={styles.stepperBtnText}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
            {!allowPartial ? <Text style={styles.returnItemMeta}>Single-item orders must be returned in full.</Text> : null}
          </View>

          <View style={styles.returnSection}>
            <Text style={styles.returnLabel}>Additional notes (optional)</Text>
            <TextInput
              style={styles.noteInputBox}
              value={note}
              onChangeText={setNote}
              placeholder="Let us know anything else we should consider"
              placeholderTextColor={Colors.dim}
              multiline
            />
          </View>

          <View style={styles.returnSection}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.returnLabel}>Photos</Text>
              <TouchableOpacity onPress={() => fileInputRef.current?.click()}>
                <Text style={styles.returnLink}>Add photo</Text>
              </TouchableOpacity>
              {/* @ts-ignore web-only input */}
              <input
                ref={fileInputRef as any}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => handleFiles(e.target.files)}
              />
            </View>
            {reason === RETURN_REASONS[0] ? <Text style={styles.returnItemMeta}>Upload 1–3 photos showing the issue.</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
              {attachments.map((att) => (
                <View key={att.id} style={styles.attachment}>
                  <Text numberOfLines={1} style={styles.attachmentText}>{att.file.name}</Text>
                  <TouchableOpacity onPress={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}>
                    <Text style={styles.returnLink}>Remove</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {attachments.length === 0 ? <Text style={styles.returnItemMeta}>No photos added.</Text> : null}
            </View>
          </View>

          <View style={styles.returnInfo}>
            <Text style={styles.returnInfoTitle}>How returns work</Text>
            <Text style={styles.returnInfoText}>
              Package the item securely, print and attach the prepaid label, and drop it off with the carrier. We’ll inspect the item before issuing your refund.
            </Text>
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={[styles.actionsRow, { marginTop: 16 }]}>
            <TouchableOpacity style={[styles.primary, submitting && { opacity: 0.6 }]} onPress={submit} disabled={submitting}>
              <Text style={styles.primaryText}>{submitting ? 'Submitting…' : 'Submit return'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondary} onPress={onClose} disabled={submitting}>
              <Text style={styles.secondaryText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function computeRemaining(order: any): Map<string, number> {
  const remaining = new Map<string, number>();
  for (const item of order.lineItems ?? []) {
    remaining.set(item.id, item.qty);
  }
  for (const ret of order.returns ?? []) {
    if (ret.status === 'canceled') continue;
    for (const item of ret.items ?? []) {
      const cur = remaining.get(item.lineItemId);
      if (cur !== undefined) {
        remaining.set(item.lineItemId, Math.max(0, cur - item.quantity));
      }
    }
  }
  return remaining;
}

const RETURN_REASONS = [
  'The product is damaged',
  'I no longer want the product',
  'The product is different from what I expected',
] as const;

const styles = StyleSheet.create({
  wrap: {
    paddingBottom: 48,
    paddingTop: 16,
    gap: 20,
  },
  hero: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: '#E6EEFF',
    color: Colors.primary,
    fontWeight: '700',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 8,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.text,
    marginBottom: 4,
  },
  subtitle: {
    color: Colors.dim,
    marginBottom: 6,
  },
  noticeCard: {
    marginTop: 8,
    padding: 18,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    gap: 10,
  },
  noticeText: {
    color: '#000',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  noticeButton: {
    backgroundColor: Colors.primary,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  noticeButtonDisabled: {
    opacity: 0.7,
  },
  noticeButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  arrival: {
    color: Colors.text,
    fontWeight: '600',
  },
  sectionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  section: {
    minWidth: 0,
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    marginBottom: 0,
  },
  sectionDesktop: {
    minWidth: 320,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 24,
  },
  sectionEqualDesktop: {
    alignSelf: 'stretch',
    height: '100%',
  },
  itemsSection: {
    alignSelf: 'stretch',
  },
  sideSection: {
    width: 340,
  },
  sectionColumn: {
    flexDirection: 'column',
    alignSelf: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 12,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 12,
  },
  itemImage: {
    width: 56,
    height: 56,
    borderRadius: 14,
  },
  itemPlaceholder: {
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
  },
  itemMeta: {
    color: Colors.dim,
    fontSize: 13,
  },
  itemPrice: {
    fontWeight: '700',
    color: Colors.text,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  summaryLabel: {
    color: Colors.dim,
  },
  summaryValue: {
    color: Colors.text,
    fontWeight: '600',
  },
  totalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e5e7eb',
    paddingTop: 10,
    marginTop: 6,
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.text,
  },
  addressLine: {
    color: Colors.text,
    marginBottom: 4,
  },
  divider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'flex-start',
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 999,
    alignItems: 'center',
  },
  primaryText: {
    color: '#fff',
    fontWeight: '700',
  },
  secondary: {
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  secondaryText: {
    color: Colors.primary,
    fontWeight: '700',
  },
  dim: {
    color: Colors.dim,
  },
  returnCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    backgroundColor: '#f9fafb',
  },
  returnTitle: {
    fontWeight: '700',
    color: Colors.text,
  },
  returnMeta: {
    color: Colors.dim,
    marginTop: 2,
  },
  returnLink: {
    color: Colors.primary,
    fontWeight: '700',
    marginTop: 4,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  returnOverlay: {
    ...StyleSheet.absoluteFillObject,
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
    zIndex: 30,
  },
  returnSheet: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    width: '100%',
    maxWidth: 720,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  returnSheetContent: {
    paddingBottom: 4,
  },
  returnModalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.text,
  },
  returnHint: {
    color: Colors.dim,
    marginTop: 4,
    marginBottom: 12,
  },
  returnSection: {
    marginTop: 12,
  },
  returnLabel: {
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 6,
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  radioRowSelected: {
    backgroundColor: '#f2f6ff',
  },
  radioBullet: {
    width: 20,
    textAlign: 'center',
    marginRight: 6,
    color: Colors.dim,
  },
  radioBulletSelected: {
    color: Colors.primary,
  },
  radioText: {
    color: Colors.text,
  },
  returnItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 10,
  },
  returnItemTitle: {
    fontWeight: '700',
    color: Colors.text,
  },
  returnItemMeta: {
    color: Colors.dim,
    fontSize: 13,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperBtn: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  stepperBtnDisabled: {
    opacity: 0.4,
  },
  stepperBtnText: {
    fontWeight: '700',
    color: Colors.text,
  },
  stepperValue: {
    minWidth: 22,
    textAlign: 'center',
    fontWeight: '700',
    color: Colors.text,
  },
  noteInputBox: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    minHeight: 80,
    padding: 10,
    color: Colors.text,
    textAlignVertical: 'top',
  },
  attachment: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    padding: 8,
    maxWidth: '100%',
  },
  attachmentText: {
    color: Colors.text,
  },
  returnInfo: {
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    marginTop: 8,
  },
  returnInfoTitle: {
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 4,
  },
  returnInfoText: {
    color: Colors.dim,
  },
  errorText: {
    color: '#dc2626',
    marginTop: 8,
  },
  trackChip: {
    alignSelf: 'flex-start',
    backgroundColor: '#E6EEFF',
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  trackChipText: {
    color: Colors.primary,
    fontWeight: '700',
  },
});
