import * as React from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Alert,
  Linking,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  BackHandler,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { Share } from 'react-native';

import { cancelOrder, initiateReturn, getReturnUploadSas } from '@/lib/ordersApi';
import { normalizeOrder, useOrders, type Order } from '@/stores/orders';
import { Colors } from './colors';
import { formatCurrency, formatDate } from '@/utils/formatters';
import { formatReturnStatus, getActiveReturn } from '@/utils/returns';

const CANCELLABLE_STATUSES = new Set(['created', 'submitted']);

function titleCase(input: string): string {
  if (!input) return '';
  return input.charAt(0).toUpperCase() + input.slice(1).replace(/[_-]/g, ' ');
}

export function OrderDetailsModal() {
  const { detailsVisible, activeOrder, closeDetails, upsertOrder } = useOrders();
  const [canceling, setCanceling] = React.useState(false);
  const [returnModalVisible, setReturnModalVisible] = React.useState(false);

  const shipmentsRaw = activeOrder?.shipments;
  const latestShipment = activeOrder?.latestShipment ?? null;

  const shipmentList = React.useMemo(() => {
    if (Array.isArray(shipmentsRaw) && shipmentsRaw.length) {
      return shipmentsRaw;
    }
    return latestShipment ? [latestShipment] : [];
  }, [shipmentsRaw, latestShipment]);

  const primaryShipment = React.useMemo(() => {
    return shipmentList.find((shipment) => shipment.trackingUrl) ?? shipmentList[0] ?? null;
  }, [shipmentList]);

  const returns = activeOrder?.returns ?? [];
  const returnEligible = Boolean(activeOrder?.returnEligible);
  const returnWindowClosesAt = activeOrder?.returnWindowClosesAt;

  const runCancel = React.useCallback(
    async (orderId: string) => {
      try {
        setCanceling(true);
        const updated = await cancelOrder(orderId);
        upsertOrder(normalizeOrder(updated));
        Alert.alert('Order canceled', 'Your order has been canceled.');
        closeDetails();
      } catch (err: any) {
        const message = err?.message || 'We could not cancel this order. Please try again or contact support.';
        Alert.alert('Unable to cancel', message);
      } finally {
        setCanceling(false);
      }
    },
    [upsertOrder, closeDetails]
  );

  const handleCancelPress = React.useCallback(() => {
    if (!activeOrder || canceling) return;
    Alert.alert('Cancel order?', 'This will stop fulfillment and issue a refund if payment has been captured.', [
      { text: 'Keep order', style: 'cancel' },
      {
        text: 'Cancel order',
        style: 'destructive',
        onPress: () => void runCancel(activeOrder.id),
      },
    ]);
  }, [activeOrder, canceling, runCancel]);

  const openTrackingUrl = React.useCallback(async (url: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert('Cannot open link', 'Your device cannot open this tracking link.');
        return;
      }
      await Linking.openURL(url);
    } catch (err: any) {
      Alert.alert('Tracking unavailable', err?.message || 'We could not open the tracking link. Please try again later.');
    }
  }, []);

  const handleTrack = React.useCallback(() => {
    if (primaryShipment?.trackingUrl) {
      void openTrackingUrl(primaryShipment.trackingUrl);
    } else {
      Alert.alert('Tracking unavailable', 'Tracking details are not available yet. Please check back soon.');
    }
  }, [openTrackingUrl, primaryShipment]);

  const handleOpenLabelLink = React.useCallback(async (url: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert('Unable to open label', 'Your device cannot open this link.');
        return;
      }
      await Linking.openURL(url);
    } catch (err: any) {
      Alert.alert('Unable to open label', err?.message || 'Please try again later.');
    }
  }, []);

  const handleCopyLabelLink = React.useCallback(async (url: string) => {
    try {
      await Share.share(
        {
          message: url,
          url,
        },
        {
          dialogTitle: 'Return label link',
        }
      );
    } catch (err: any) {
      Alert.alert('Share failed', err?.message || 'We could not share the link.');
    }
  }, []);

  const statusNormalized = (activeOrder?.status || '').toLowerCase();
  const canCancel = Boolean(activeOrder && CANCELLABLE_STATUSES.has(statusNormalized) && shipmentList.length === 0);
  const latestReturn = React.useMemo(() => getActiveReturn(returns), [returns]);
  const statusLabel = latestReturn ? formatReturnStatus(latestReturn.status) : titleCase(activeOrder?.status || 'Processing');

  if (!detailsVisible || !activeOrder) {
    return null;
  }

  const { lineItems, totals, shippingAddress, estimatedDelivery, createdAt } = activeOrder;
  const arriveText = estimatedDelivery ? formatDate(estimatedDelivery, { month: 'short', day: 'numeric' }) : 'TBD';
  const canTrack = !!primaryShipment?.trackingUrl;

  return (
    <>
      <Modal animationType="slide" transparent visible onRequestClose={closeDetails}>
        <View style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={closeDetails} accessibilityRole="button" accessibilityLabel="Close order details" />
          <View style={styles.sheet}>
            <View style={styles.grabber} />
            <View style={styles.headerRow}>
              <View>
                <Text style={styles.title}>Order #{activeOrder.id}</Text>
                <View style={styles.statusChip}>
                <Ionicons name="time-outline" size={16} color={Colors.primary} />
                <Text style={styles.statusText}>{statusLabel}</Text>
              </View>
            </View>
            <TouchableOpacity onPress={closeDetails} accessibilityRole="button" accessibilityLabel="Close order details">
              <Ionicons name="close" size={24} color={Colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Items</Text>
              {lineItems.map((item) => (
                <View key={item.id} style={styles.itemRow}>
                  <View style={styles.itemIcon}>
                    <Ionicons name="pricetag" size={20} color={Colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                    <Text style={styles.itemMeta}>Qty {item.qty}</Text>
                  </View>
                  <Text style={styles.itemPrice}>{formatCurrency(item.unitPrice * item.qty)}</Text>
                </View>
              ))}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Order Info</Text>
              <InfoRow label="Order date" value={formatDate(createdAt)} />
              <InfoRow label="Total" value={formatCurrency(totals.total)} />
              <InfoRow label="Estimated Arrival" value={arriveText} />
              {totals.shipping ? <InfoRow label="Shipping" value={formatCurrency(totals.shipping)} /> : null}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Shipments</Text>
              {shipmentList.length ? (
                shipmentList.map((shipment, index) => {
                  const key = shipment.trackingNumber ?? shipment.trackingUrl ?? `shipment_${index}`;
                  const statusLabel = shipment.status ? titleCase(shipment.status) : 'Processing';
                  const substatus = shipment.shippo?.substatus ? titleCase(shipment.shippo.substatus) : undefined;
                  const lastUpdate = shipment.shippo?.statusDate ? formatDate(shipment.shippo.statusDate, { month: 'short', day: 'numeric' }) : undefined;
                  const locationParts = [
                    shipment.shippo?.location?.city,
                    shipment.shippo?.location?.state,
                    shipment.shippo?.location?.country,
                  ].filter(Boolean);
                  return (
                    <View key={key} style={styles.shipmentCard}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={styles.shipmentLabel} numberOfLines={1}>
                          {shipment.carrier || 'Shipment'}
                          {shipment.trackingNumber ? ` · ${shipment.trackingNumber}` : ''}
                        </Text>
                        <Text style={styles.shipmentStatus}>{statusLabel}</Text>
                        {substatus ? <Text style={styles.shipmentMeta}>{substatus}</Text> : null}
                        {shipment.shippedAt ? (
                          <Text style={styles.shipmentMeta}>Shipped {formatDate(shipment.shippedAt, { month: 'short', day: 'numeric' })}</Text>
                        ) : null}
                        {shipment.estimatedDelivery ? (
                          <Text style={styles.shipmentMeta}>ETA {formatDate(shipment.estimatedDelivery, { month: 'short', day: 'numeric' })}</Text>
                        ) : null}
                        {lastUpdate ? <Text style={styles.shipmentMeta}>Updated {lastUpdate}</Text> : null}
                        {locationParts.length ? <Text style={styles.shipmentMeta}>{locationParts.join(', ')}</Text> : null}
                      </View>
                      {shipment.trackingUrl ? (
                        <TouchableOpacity
                          style={styles.shipmentTrackBtn}
                          onPress={() => {
                            if (shipment.trackingUrl) {
                              void openTrackingUrl(shipment.trackingUrl);
                            }
                          }}
                          accessibilityRole="button"
                        >
                          <Text style={styles.shipmentTrackText}>Track</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })
              ) : (
                <Text style={styles.placeholderText}>Tracking updates will appear after your order ships.</Text>
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Returns</Text>
              {returns.length ? (
                returns.map((ret) => {
                  const labelUrlRaw =
                    ret.label?.labelUrl ??
                    (ret.label as any)?.label_url ??
                    (ret.label as any)?.url ??
                    null;
                  const labelUrl =
                    typeof labelUrlRaw === 'string' && labelUrlRaw.trim().length ? labelUrlRaw.trim() : '';
                  return (
                    <View key={ret.id} style={styles.returnCard}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={styles.returnTitle}>{formatReturnStatus(ret.status)}</Text>
                        <Text style={styles.returnMeta}>Reason: {ret.reason}</Text>
                        <Text style={styles.returnMeta}>Requested {formatDate(ret.createdAt, { month: 'short', day: 'numeric' })}</Text>
                        {labelUrl ? (
                          <View style={styles.returnActionRow}>
                            <TouchableOpacity onPress={() => void handleOpenLabelLink(labelUrl)}>
                              <Text style={styles.returnLink}>Link to shipping label</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => void handleCopyLabelLink(labelUrl)}>
                              <Text style={styles.returnLink}>Copy or share label</Text>
                            </TouchableOpacity>
                          </View>
                        ) : null}
                        {ret.status === 'label_created' ? (
                          <Text style={styles.returnMeta}>Return started — print the label, pack your item, and drop it off with the carrier.</Text>
                        ) : null}
                        {ret.status === 'received' ? (
                          <Text style={styles.returnMeta}>We are inspecting your return before issuing a refund.</Text>
                        ) : null}
                        {ret.status === 'completed' ? (
                          <Text style={styles.returnMeta}>Return completed — refund issued.</Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })
              ) : (
                <Text style={styles.placeholderText}>No return requests yet.</Text>
              )}
              {returnWindowClosesAt ? (
                <Text style={styles.returnMeta}>Return window closes {formatDate(returnWindowClosesAt, { month: 'short', day: 'numeric' })}</Text>
              ) : null}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Shipping Address</Text>
              {shippingAddress ? (
                <View>
                  <Text style={styles.addressLine}>{shippingAddress.name}</Text>
                  <Text style={styles.addressLine}>{shippingAddress.address1}</Text>
                  {shippingAddress.address2 ? <Text style={styles.addressLine}>{shippingAddress.address2}</Text> : null}
                  <Text style={styles.addressLine}>
                    {shippingAddress.city}, {shippingAddress.stateCode ?? shippingAddress.countryCode} {shippingAddress.zip}
                  </Text>
                </View>
              ) : (
                <Text style={styles.addressLine}>Shipping address will appear once set.</Text>
              )}
            </View>

          </ScrollView>

          {returnEligible ? (
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => {
                setReturnModalVisible(true);
              }}
            >
              <Text style={styles.cancelButtonText}>Initiate Return</Text>
            </TouchableOpacity>
          ) : null}

          {canCancel ? (
            <TouchableOpacity
              style={[styles.cancelButton, canceling && styles.cancelButtonDisabled]}
              onPress={handleCancelPress}
              disabled={canceling}
            >
              <Text style={styles.cancelButtonText}>{canceling ? 'Canceling…' : 'Cancel Order'}</Text>
            </TouchableOpacity>
          ) : null}

          {canTrack ? (
            <TouchableOpacity style={styles.primaryButton} onPress={handleTrack}>
              <Text style={styles.primaryButtonText}>Track Order</Text>
            </TouchableOpacity>
          ) : shipmentList.length ? (
            <View style={styles.trackHint}>
              <Text style={styles.trackHintText}>Tracking link will appear once the carrier shares it.</Text>
            </View>
          ) : null}
        </View>
        <ReturnInitiateModal
          visible={returnModalVisible}
          onClose={() => setReturnModalVisible(false)}
          order={activeOrder}
          onLabelReady={(url) => {
            if (url) {
              void handleOpenLabelLink(url);
            }
          }}
          onSuccess={(updated) => {
            upsertOrder(updated);
            setReturnModalVisible(false);
          }}
        />
      </View>
    </Modal>
    </>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

type ReturnAttachment = {
  id: string;
  uri: string;
  mime: string;
  size: number;
  blobName?: string;
  uploadedUrl?: string;
};

const RETURN_REASONS = [
  'The product is damaged',
  'I no longer want the product',
  'The product is different from what I expected',
] as const;

function ReturnInitiateModal({
  visible,
  onClose,
  order,
  onSuccess,
  onLabelReady,
}: {
  visible: boolean;
  onClose(): void;
  order: Order;
  onSuccess(updated: ReturnType<typeof normalizeOrder>): void;
  onLabelReady?(labelUrl: string | null): void;
}) {
  const allowPartial = order.lineItems.length > 1;
  const [reason, setReason] = React.useState<typeof RETURN_REASONS[number]>(RETURN_REASONS[0]);
  const [note, setNote] = React.useState('');
  const [attachments, setAttachments] = React.useState<ReturnAttachment[]>([]);
  const [quantities, setQuantities] = React.useState<Record<string, number>>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const dismiss = React.useCallback(() => {
    if (submitting) return;
    onClose();
  }, [submitting, onClose]);

  React.useEffect(() => {
    if (visible) {
      const remaining = computeRemaining(order);
      const initial: Record<string, number> = {};
      for (const item of order.lineItems) {
        const remainingQty = remaining.get(item.id) ?? 0;
        initial[item.id] = allowPartial ? 0 : remainingQty;
      }
      setQuantities(initial);
      setReason(RETURN_REASONS[0]);
      setNote('');
      setAttachments([]);
      setError(null);
    }
  }, [visible, order, allowPartial]);

  React.useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss();
      return true;
    });
    return () => sub.remove();
  }, [visible, dismiss]);

  const remainingMap = React.useMemo(() => computeRemaining(order), [order]);

  const handleAdjust = (lineItemId: string, delta: number, max: number, min: number) => {
    setQuantities((prev) => {
      const next = { ...prev };
      const current = next[lineItemId] ?? 0;
      const updated = Math.max(min, Math.min(max, current + delta));
      next[lineItemId] = updated;
      return next;
    });
  };

  const pickAttachment = async () => {
    try {
      if (attachments.length >= 3) {
        Alert.alert('Limit reached', 'You can add up to 3 photos.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'images',
        quality: 0.9,
        selectionLimit: 1,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      let mime = asset.type === 'video' ? 'image/jpeg' : asset.mimeType || asset.type || 'image/jpeg';
      let uri = asset.uri;
      let size = asset.fileSize ?? 0;
      if (mime.toLowerCase().includes('heic')) {
        const converted = await ImageManipulator.manipulateAsync(asset.uri, [], { format: ImageManipulator.SaveFormat.JPEG, compress: 0.92 });
        uri = converted.uri;
        mime = 'image/jpeg';
        size = converted.width && converted.height ? (converted.width * converted.height) / 3 : size;
      }
      const file = new File(uri);
      const attachment: ReturnAttachment = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        uri: file.uri,
        mime: file.type || mime,
        size: file.size ?? size ?? 0,
      };
      setAttachments((prev) => [...prev, attachment]);
    } catch (err: any) {
      Alert.alert('Attach failed', err?.message || String(err));
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((att) => att.id !== id));
  };

  const submit = async () => {
    try {
      setError(null);
      if (!reason) {
        setError('Select a return reason.');
        return;
      }
      const items = order.lineItems
        .map((item) => ({ id: item.id, qty: quantities[item.id] ?? 0 }))
        .filter((item) => item.qty > 0)
        .map((item) => ({ lineItemId: item.id, quantity: item.qty }));
      if (!items.length) {
        setError('Select at least one item to return.');
        return;
      }
      if (reason === RETURN_REASONS[0] && (attachments.length < 1 || attachments.length > 3)) {
        setError('Please upload 1-3 photos showing the damage.');
        return;
      }

      setSubmitting(true);

      const uploaded = [] as Array<{ blobName: string; url: string }>;
      const uploadStart = Date.now();
      const orderSlug = order.id.replace(/[^a-zA-Z0-9_-]/g, '') || `order_${uploadStart}`;
      for (let i = 0; i < attachments.length; i += 1) {
        const attachment = attachments[i];
        if (attachment.blobName && attachment.uploadedUrl) {
          uploaded.push({ blobName: attachment.blobName, url: attachment.uploadedUrl });
          continue;
        }
        const requestedBlobName = attachment.blobName ?? `returns-${orderSlug}-${uploadStart}-${i}.jpg`;
        const sas = await getReturnUploadSas(requestedBlobName, attachment.mime || 'image/jpeg');
        const file = new File(attachment.uri);
        const putRes = await expoFetch(sas.uploadUrl, {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': file.type || attachment.mime || 'image/jpeg',
          },
          body: file,
        });
        if (!putRes.ok && putRes.status !== 201) {
          throw new Error(`Image upload failed (${putRes.status})`);
        }
        const finalBlobName = sas.blobName || requestedBlobName;
        uploaded.push({ blobName: finalBlobName, url: sas.blobUrl });
      }

      if (uploaded.length) {
        setAttachments((prev) =>
          prev.map((att, idx) => ({
            ...att,
            blobName: uploaded[idx]?.blobName ?? att.blobName,
            uploadedUrl: uploaded[idx]?.url ?? att.uploadedUrl,
          }))
        );
      }

      const response = await initiateReturn(order.id, {
        reason,
        note: note.trim() || undefined,
        items,
        attachments: uploaded.length ? uploaded : undefined,
      });

      const normalized = normalizeOrder(response.order ?? response);
      const responseReturn = (response as any)?.return;
      const labelUrlRaw =
        responseReturn?.label?.labelUrl ??
        responseReturn?.label?.label_url ??
        responseReturn?.label?.label_file ??
        responseReturn?.label?.url ??
        null;
      const normalizedReturn =
        (normalized.returns ?? []).find((ret) => ret.id === responseReturn?.id) ?? getActiveReturn(normalized.returns);
      const normalizedLabelRaw =
        normalizedReturn?.label?.labelUrl ??
        (normalizedReturn?.label as any)?.label_url ??
        (normalizedReturn?.label as any)?.label_file ??
        (normalizedReturn?.label as any)?.url ??
        null;
      const labelUrl =
        typeof (labelUrlRaw ?? normalizedLabelRaw) === 'string'
          ? (labelUrlRaw ?? normalizedLabelRaw).trim()
          : '';

      onSuccess(normalized);
      if (onLabelReady && labelUrl) {
        onLabelReady(labelUrl);
      }
      onClose();
    } catch (err: any) {
      Alert.alert('Return failed', err?.message || String(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!visible) {
    return null;
  }

  return (
    <View style={styles.returnModalContainer}>
      <KeyboardAvoidingView
        style={styles.returnModalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
      >
        <TouchableWithoutFeedback onPress={dismiss}>
          <View style={{ flex: 1 }} />
        </TouchableWithoutFeedback>
        <View style={styles.returnModalSheet}>
          <View style={styles.returnModalHeader}>
            <Text style={styles.returnModalTitle}>Initiate Return</Text>
            <TouchableOpacity onPress={dismiss}>
              <Ionicons name="close" size={22} color={Colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: 16 }}>
            <View style={{ gap: 12 }}>
              <Text style={styles.fieldLabel}>Reason</Text>
              {RETURN_REASONS.map((option) => {
                const selected = reason === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[styles.radioRow, selected && styles.radioRowSelected]}
                    onPress={() => setReason(option)}
                  >
                    <Ionicons
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={selected ? Colors.primary : '#9CA3AF'}
                    />
                    <Text style={styles.radioLabel}>{option}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={{ gap: 12 }}>
              <Text style={styles.fieldLabel}>Items</Text>
              {order.lineItems.map((item) => {
                const remaining = remainingMap.get(item.id) ?? 0;
                const quantity = quantities[item.id] ?? 0;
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
                        onPress={() => handleAdjust(item.id, -1, max, min)}
                        disabled={quantity <= min || remaining === 0}
                        style={[styles.stepperBtn, (quantity <= min || remaining === 0) && styles.stepperBtnDisabled]}
                      >
                        <Ionicons name="remove" size={18} color="#111" />
                      </TouchableOpacity>
                      <Text style={styles.stepperValue}>{quantity}</Text>
                      <TouchableOpacity
                        onPress={() => handleAdjust(item.id, 1, max, min)}
                        disabled={quantity >= max}
                        style={[styles.stepperBtn, quantity >= max && styles.stepperBtnDisabled]}
                      >
                        <Ionicons name="add" size={18} color="#111" />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
              {!allowPartial ? (
                <Text style={styles.returnItemMeta}>Single-item orders must be returned in full.</Text>
              ) : null}
            </View>

            <View style={{ gap: 12 }}>
              <Text style={styles.fieldLabel}>Additional notes (optional)</Text>
              <TextInput
                style={styles.noteInput}
                placeholder="Let us know anything else we should consider"
                placeholderTextColor={Colors.placeholder}
                multiline
                value={note}
                onChangeText={setNote}
              />
            </View>

            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.fieldLabel}>Photos</Text>
                <TouchableOpacity onPress={pickAttachment}>
                  <Text style={styles.returnLink}>Add photo</Text>
                </TouchableOpacity>
              </View>
              {reason === RETURN_REASONS[0] ? (
                <Text style={styles.returnItemMeta}>Upload 1–3 photos showing the issue.</Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
                {attachments.map((att) => (
                  <View key={att.id} style={styles.attachmentThumb}>
                    <Image source={{ uri: att.uri }} style={{ width: 64, height: 64, borderRadius: 8 }} />
                    <TouchableOpacity style={styles.attachmentRemove} onPress={() => removeAttachment(att.id)}>
                      <Ionicons name="close" size={16} color="#fff" />
                    </TouchableOpacity>
                  </View>
                ))}
                {attachments.length === 0 ? <Text style={styles.returnItemMeta}>No photos added.</Text> : null}
              </View>
            </View>

            <View style={styles.returnInfoBox}>
              <Text style={styles.returnInfoTitle}>How returns work</Text>
              <Text style={styles.returnInfoText}>Package the item securely, print and attach the prepaid label, and drop it off with the carrier. We’ll inspect the item before issuing your refund.</Text>
            </View>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <TouchableOpacity
              style={[styles.primaryButton, submitting && { opacity: 0.6 }]}
              onPress={submit}
              disabled={submitting}
            >
              <Text style={styles.primaryButtonText}>{submitting ? 'Submitting…' : 'Submit return'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelButton} onPress={dismiss} disabled={submitting}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function computeRemaining(order: Order): Map<string, number> {
  const remaining = new Map<string, number>();
  for (const item of order.lineItems) {
    remaining.set(item.id, item.qty);
  }
  for (const ret of order.returns ?? []) {
    if (ret.status === 'canceled') continue;
    for (const item of ret.items ?? []) {
      const current = remaining.get(item.lineItemId);
      if (current !== undefined) {
        remaining.set(item.lineItemId, Math.max(0, current - item.quantity));
      }
    }
  }
  return remaining;
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
  },
  sheet: {
    alignSelf: 'stretch',
    width: '100%',
    flexGrow: 1,
    backgroundColor: Colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
    paddingHorizontal: 20,
    paddingBottom: 24,
    maxHeight: '88%',
    minHeight: 320,
  },
  grabber: {
    width: 60,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#D1D5DB',
    alignSelf: 'center',
    marginBottom: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
  },
  statusChip: {
    marginTop: 6,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#EEF2FF',
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.primary,
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 4,
    paddingBottom: 16,
    gap: 16,
  },
  section: {
    backgroundColor: '#F9FAFB',
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  itemMeta: {
    fontSize: 12,
    color: '#6B7280',
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  infoLabel: {
    fontSize: 13,
    color: '#6B7280',
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  addressLine: {
    fontSize: 13,
    color: Colors.text,
  },
  returnCard: {
    borderRadius: 14,
    backgroundColor: '#fff',
    padding: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 4,
  },
  returnTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.text,
  },
  returnMeta: {
    fontSize: 12,
    color: '#6B7280',
  },
  returnLink: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.primary,
  },
  returnActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    flexWrap: 'wrap',
  },
  shipmentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    padding: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  shipmentLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  shipmentStatus: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.primary,
  },
  shipmentMeta: {
    fontSize: 12,
    color: '#6B7280',
  },
  shipmentTrackBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.primary,
  },
  shipmentTrackText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  placeholderText: {
    fontSize: 13,
    color: '#6B7280',
  },
  cancelButton: {
    marginTop: 12,
    backgroundColor: '#FEE2E2',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  cancelButtonDisabled: {
    opacity: 0.6,
  },
  cancelButtonText: {
    color: '#DC2626',
    fontWeight: '700',
    fontSize: 15,
  },
  primaryButton: {
    marginTop: 12,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  trackHint: {
    marginTop: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
  },
  trackHintText: {
    color: '#6B7280',
    fontSize: 13,
    textAlign: 'center',
  },
  returnModalContainer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 20,
  },
  returnModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  returnModalSheet: {
    maxHeight: '88%',
    backgroundColor: Colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 24,
    gap: 16,
  },
  returnModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  returnModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
  },
  fieldLabel: {
    fontWeight: '700',
    color: Colors.text,
    fontSize: 14,
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#fff',
  },
  radioRowSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#EEF2FF',
  },
  radioLabel: {
    fontSize: 13,
    color: Colors.text,
    flex: 1,
  },
  returnItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#fff',
    padding: 12,
  },
  returnItemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  returnItemMeta: {
    fontSize: 12,
    color: '#6B7280',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnDisabled: {
    opacity: 0.4,
  },
  stepperValue: {
    fontWeight: '700',
    fontSize: 14,
    color: Colors.text,
  },
  noteInput: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    minHeight: 90,
    textAlignVertical: 'top',
    color: Colors.text,
  },
  attachmentThumb: {
    position: 'relative',
    width: 64,
    height: 64,
  },
  attachmentRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  returnInfoBox: {
    backgroundColor: '#EEF2FF',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  returnInfoTitle: {
    fontWeight: '700',
    color: Colors.text,
  },
  returnInfoText: {
    fontSize: 12,
    color: '#4B5563',
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
  },
});
