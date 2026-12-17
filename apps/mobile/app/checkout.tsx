import * as React from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useStripe } from '@stripe/stripe-react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCart } from '@/stores/cart';
import { createPaymentIntent } from '@/lib/shopApi';
import {
  submitOrder,
  type ShippingPayload,
  createDraftOrder,
  cancelDraftOrder,
  getOrder as fetchOrder,
} from '@/lib/ordersApi';
import { ScreenHeader } from '@/ui/ScreenHeader';
import { Colors } from '@/ui/colors';
import { normalizeOrder, useOrders } from '@/stores/orders';
import { buildSavedAddresses } from '@/utils/addresses';
import { useLegalDocuments } from '@/hooks/useLegalDocuments';
import { LegalDocumentModal } from '@/ui/LegalDocumentModal';
import { IpConsentReminder } from '@/ui/IpConsentReminder';
import { getContentIpAcceptance, isDocumentAccepted } from '@/lib/legalHelpers';

const isIOS = Platform.OS === 'ios';
const formatMoney = (value: number) => `$${((value ?? 0) / 100).toFixed(2)}`;

const initialShipping: ShippingPayload = {
  name: '',
  address1: '',
  address2: '',
  city: '',
  stateCode: '',
  countryCode: 'US',
  zip: '',
  phone: '',
  email: '',
  saved: false,
};

export default function CheckoutScreen() {
  const router = useRouter();
  const { items, totals, refresh, lockedOrderId } = useCart();
  const { addOrder, orders } = useOrders();
  const stripe = useStripe();
  const [shipping, setShipping] = React.useState(initialShipping);
  const [loading, setLoading] = React.useState(false);
  const [saveShipping, setSaveShipping] = React.useState(false);
  const [selectedSavedOrderId, setSelectedSavedOrderId] = React.useState<string | null>(null);
  const [draftOrder, setDraftOrder] = React.useState<any | null>(null);
  const [creatingDraft, setCreatingDraft] = React.useState(false);
  const [cancellingDraft, setCancellingDraft] = React.useState(false);
  const [hydratingDraft, setHydratingDraft] = React.useState(false);
  const {
    documents: legalDocuments,
    loading: legalLoading,
    error: legalError,
  } = useLegalDocuments();
  const filteredLegalDocs = React.useMemo(
    () => legalDocuments.filter((doc) => doc.id !== 'cookies-notice'),
    [legalDocuments]
  );
  const pendingLegalDocs = React.useMemo(
    () => filteredLegalDocs.filter((doc) => !isDocumentAccepted(doc)),
    [filteredLegalDocs]
  );
  const ipDoc = React.useMemo(
    () =>
      pendingLegalDocs.find((doc) => doc.id === 'content-ip') ||
      filteredLegalDocs.find((doc) => doc.id === 'content-ip') ||
      null,
    [pendingLegalDocs, filteredLegalDocs]
  );
  const ipConsentText =
    ipDoc?.acknowledgementText ||
    'I confirm I own or have rights to these designs and they do not contain logos, team names, or famous characters.';
  const contentIpAcceptance = React.useMemo(
    () => getContentIpAcceptance(legalDocuments),
    [legalDocuments]
  );
  const [ipConsentChecked, setIpConsentChecked] = React.useState(false);
  const [legalModalVisible, setLegalModalVisible] = React.useState(false);
  const [legalModalDoc, setLegalModalDoc] = React.useState<string | null>(null);

  React.useEffect(() => {
    setIpConsentChecked(Boolean(contentIpAcceptance));
  }, [contentIpAcceptance?.version]);

  const summary = totals();
  const subtotal = summary.subtotal;
  const shippingDue = summary.shipping ?? 0;
  const taxDue = summary.tax ?? 0;
  const discount = summary.discount ?? 0;
  const totalDue = summary.total ?? subtotal;
  const hasItemizedCharges = shippingDue > 0 || taxDue > 0 || discount > 0;
  const isLocked = Boolean(lockedOrderId || draftOrder);
  const activeOrderId = lockedOrderId || draftOrder?.id || null;
  const addressEditable = !isLocked && !hydratingDraft;

  const savedAddresses = React.useMemo(() => buildSavedAddresses(orders), [orders]);

  React.useEffect(() => {
    let active = true;
    if (!lockedOrderId) {
      setDraftOrder(null);
      setHydratingDraft(false);
      return;
    }
    setHydratingDraft(true);
    fetchOrder(lockedOrderId)
      .then((order) => {
        if (!active) return;
        setDraftOrder(order);
        if (order?.shippingAddress) {
          setShipping({
            name: order.shippingAddress.name ?? '',
            address1: order.shippingAddress.address1 ?? '',
            address2: order.shippingAddress.address2 ?? '',
            city: order.shippingAddress.city ?? '',
            stateCode: order.shippingAddress.stateCode ?? '',
            countryCode: order.shippingAddress.countryCode ?? '',
            zip: order.shippingAddress.zip ?? '',
            phone: order.shippingAddress.phone ?? '',
            email: order.shippingAddress.email ?? '',
            saved: Boolean(order.shippingAddress.saved),
          });
          setSaveShipping(Boolean(order.shippingAddress.saved));
        }
      })
      .catch((err) => {
        if (__DEV__) console.warn('[checkout] draft hydrate failed', err?.message || err);
      })
      .finally(() => {
        if (active) setHydratingDraft(false);
      });
    return () => {
      active = false;
    };
  }, [lockedOrderId]);

  const onChange = (field: keyof ShippingPayload, value: string) => {
    setShipping((prev) => ({ ...prev, [field]: value }));
  };

  const validate = React.useCallback(() => {
    if (!shipping.name.trim()) return 'Name is required';
    if (!shipping.address1.trim()) return 'Address is required';
    if (!shipping.city.trim()) return 'City is required';
    if (!shipping.countryCode.trim()) return 'Country is required';
    if (!shipping.zip.trim()) return 'ZIP / Postal code is required';
    return null;
  }, [shipping]);

  const handleViewLegalDoc = React.useCallback(
    (docId?: string) => {
      const resolved = docId || filteredLegalDocs[0]?.id || null;
      if (!resolved) return;
      setLegalModalDoc(resolved);
      setLegalModalVisible(true);
    },
    [filteredLegalDocs]
  );

  const handleCreateDraft = React.useCallback(async () => {
    if (!items.length) {
      Alert.alert('Cart empty', 'Add at least one item to checkout.');
      return;
    }
    if (ipConsentText && !ipConsentChecked) {
      Alert.alert('Review required', 'Please agree to the Content & IP Rules before continuing.');
      return;
    }
    if (ipConsentText && !contentIpAcceptance) {
      Alert.alert('Almost there', 'We could not verify your Content & IP agreement yet. Please try again.');
      return;
    }
    const error = validate();
    if (error) {
      Alert.alert('Missing information', error);
      return;
    }
    try {
      setCreatingDraft(true);
      const response = await createDraftOrder({
        shipping: { ...shipping, saved: saveShipping },
        contentIpAcceptance: contentIpAcceptance || undefined,
      });
      setDraftOrder(response.order);
      await refresh().catch(() => {});
    } catch (err: any) {
      Alert.alert('Unable to continue', err?.message || 'Please try again.');
    } finally {
      setCreatingDraft(false);
    }
  }, [items.length, shipping, saveShipping, refresh, validate]);

  const handleCancelDraft = React.useCallback(async () => {
    if (!activeOrderId) return;
    try {
      setCancellingDraft(true);
      await cancelDraftOrder({ orderId: activeOrderId });
      setDraftOrder(null);
      await refresh().catch(() => {});
    } catch (err: any) {
      Alert.alert('Cancel failed', err?.message || 'Please try again.');
    } finally {
      setCancellingDraft(false);
    }
  }, [activeOrderId, refresh]);

  const handleCheckout = React.useCallback(async () => {
    if (!items.length) {
      Alert.alert('Cart empty', 'Add at least one item to checkout.');
      return;
    }

    if (!activeOrderId) {
      const error = validate();
      if (error) {
        Alert.alert('Missing information', error);
      } else {
        Alert.alert('Address required', 'Confirm your shipping details before continuing to payment.');
      }
      return;
    }

    if (ipConsentText && !ipConsentChecked) {
      Alert.alert('Review required', 'Please agree to the Content & IP Rules before continuing.');
      return;
    }
    if (ipConsentText && !contentIpAcceptance) {
      Alert.alert('Almost there', 'We could not verify your Content & IP agreement yet. Please try again.');
      return;
    }
    try {
      setLoading(true);
      const paymentIntent = await createPaymentIntent({ customerEmail: shipping.email });

      const init = await stripe.initPaymentSheet({
        merchantDisplayName: 'Furrywise',
        paymentIntentClientSecret: paymentIntent.clientSecret,
        defaultBillingDetails: {
          name: shipping.name,
          email: shipping.email || undefined,
          phone: shipping.phone || undefined,
          address: {
            line1: shipping.address1,
            line2: shipping.address2,
            city: shipping.city,
            postalCode: shipping.zip,
            country: shipping.countryCode,
            state: shipping.stateCode,
          },
        },
      });

      if (init.error) {
        throw new Error(init.error.message);
      }

      const present = await stripe.presentPaymentSheet();
      if (present.error) {
        throw new Error(present.error.message);
      }

      const orderDoc = await submitOrder({
        paymentIntentId: paymentIntent.paymentIntentId,
        orderId: activeOrderId,
        shipping: activeOrderId ? undefined : { ...shipping, saved: saveShipping },
        contentIpAcceptance: contentIpAcceptance || undefined,
      });
      const normalized = normalizeOrder(orderDoc);
      addOrder(normalized);
      await refresh().catch(() => {});
      router.replace({ pathname: '/order-receipt', params: { orderId: normalized.id } });
    } catch (err: any) {
      console.error('[checkout] failed', err);
      Alert.alert('Checkout failed', err?.message || 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [
    router,
    shipping,
    stripe,
    refresh,
    addOrder,
    items.length,
    activeOrderId,
    saveShipping,
    validate,
    ipConsentChecked,
    contentIpAcceptance,
    ipConsentText,
  ]);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={isIOS ? 'padding' : 'height'}
      keyboardVerticalOffset={isIOS ? 0 : 24}
    >
      <View style={styles.screen}>
        <ScreenHeader title="Checkout" onBack={() => router.back()} />
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Shipping Details</Text>
            {isLocked ? (
              <Text style={styles.lockNotice}>Order details saved. Please cancel to make changes.</Text>
            ) : (
              <Text style={styles.lockNoticeMuted}>Taxes & shipping are calculated after you continue.</Text>
            )}
            {hydratingDraft ? (
              <View style={styles.lockBanner}>
                <ActivityIndicator size="small" color={Colors.primary} />
                <Text style={styles.lockBannerText}>Loading your checkout…</Text>
              </View>
            ) : null}
            {savedAddresses.length > 0 ? (
              <View style={styles.savedList}>
                <Text style={styles.savedTitle}>Saved Addresses</Text>
                {savedAddresses.map((entry) => {
                  const isSelected = selectedSavedOrderId === entry.orderId;
                  return (
                    <TouchableOpacity
                      key={entry.orderId}
                      style={[
                        styles.savedItem,
                        isSelected && styles.savedItemSelected,
                        !addressEditable && styles.savedItemDisabled,
                      ]}
                      disabled={!addressEditable}
                      onPress={() => {
                        if (!addressEditable) return;
                        setShipping({ ...entry.shipping, saved: true });
                        setSelectedSavedOrderId(entry.orderId);
                        setSaveShipping(true);
                      }}
                      activeOpacity={0.85}
                    >
                      <Ionicons
                        name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                        size={20}
                        color={isSelected ? Colors.primary : Colors.dim}
                      />
                      <View style={styles.savedItemInfo}>
                        {entry.lines.map((line, idx) => (
                          <Text key={`${entry.orderId}_line_${idx}`} style={styles.savedItemLine}>
                            {line}
                          </Text>
                        ))}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          <TextInput
            style={styles.input}
            placeholder="Full name"
            placeholderTextColor={Colors.placeholder}
            value={shipping.name}
            onChangeText={(text) => onChange('name', text)}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor={Colors.placeholder}
            keyboardType="email-address"
            autoCapitalize="none"
            value={shipping.email}
            onChangeText={(text) => onChange('email', text)}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="Phone"
            placeholderTextColor={Colors.placeholder}
            keyboardType="phone-pad"
            value={shipping.phone}
            onChangeText={(text) => onChange('phone', text)}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="Address line 1"
            placeholderTextColor={Colors.placeholder}
            value={shipping.address1}
            onChangeText={(text) => onChange('address1', text)}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="Address line 2 (optional)"
            placeholderTextColor={Colors.placeholder}
            value={shipping.address2}
            onChangeText={(text) => onChange('address2', text)}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="City"
            placeholderTextColor={Colors.placeholder}
            value={shipping.city}
            onChangeText={(text) => onChange('city', text)}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="State / Province"
            placeholderTextColor={Colors.placeholder}
            value={shipping.stateCode}
            onChangeText={(text) => onChange('stateCode', text)}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="Country"
            placeholderTextColor={Colors.placeholder}
            value={shipping.countryCode}
            onChangeText={(text) => onChange('countryCode', text.toUpperCase())}
            editable={addressEditable}
          />
          <TextInput
            style={styles.input}
            placeholder="ZIP / Postal code"
            placeholderTextColor={Colors.placeholder}
            value={shipping.zip}
            onChangeText={(text) => onChange('zip', text)}
            editable={addressEditable}
          />
          <TouchableOpacity
            style={styles.saveRow}
            activeOpacity={0.8}
            disabled={!addressEditable}
            onPress={() => {
              setSaveShipping((prev) => {
                const next = !prev;
                setShipping((prevShipping) => ({ ...prevShipping, saved: next }));
                return next;
              });
            }}
          >
            <Ionicons
              name={saveShipping ? 'checkbox-outline' : 'square-outline'}
              size={20}
              color={saveShipping ? Colors.primary : Colors.dim}
            />
            <Text style={styles.saveRowText}>Save this address for next time</Text>
          </TouchableOpacity>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Order Summary</Text>
            <View style={styles.summaryList}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Items</Text>
                <Text style={styles.summaryValue}>{items.length}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Subtotal</Text>
                <Text style={styles.summaryValue}>{formatMoney(subtotal)}</Text>
              </View>
          {hasItemizedCharges ? (
            <>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Shipping</Text>
                <Text style={styles.summaryValue}>{formatMoney(shippingDue)}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Tax</Text>
                    <Text style={styles.summaryValue}>{formatMoney(taxDue)}</Text>
                  </View>
                  {discount > 0 ? (
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabel}>Discounts</Text>
                      <Text style={[styles.summaryValue, { color: '#059669' }]}>- {formatMoney(discount)}</Text>
                    </View>
                  ) : null}
                </>
              ) : null}
              <View style={[styles.summaryRow, styles.summaryDivider]}>
                <Text style={[styles.summaryLabel, styles.summaryTotalLabel]}>Total</Text>
                <Text style={[styles.summaryValue, styles.summaryTotalValue]}>
                  {formatMoney(hasItemizedCharges ? totalDue : subtotal)}
                </Text>
              </View>
            </View>
            {!hasItemizedCharges ? (
              <Text style={styles.summaryHint}>Tax & shipping will be added once you confirm your address.</Text>
            ) : null}
          </View>

          {ipConsentText ? (
            <IpConsentReminder
              text={ipConsentText}
              checked={ipConsentChecked}
              onToggle={() => setIpConsentChecked((prev) => !prev)}
              onViewRules={() => handleViewLegalDoc('content-ip')}
              disabled={!!activeOrderId || legalLoading || loading || creatingDraft || hydratingDraft}
            />
          ) : null}
          {legalError ? <Text style={styles.errorText}>{legalError}</Text> : null}

          {isLocked ? (
            <>
              <TouchableOpacity
                style={[
                  styles.secondaryButton,
                  (cancellingDraft || loading) && styles.secondaryButtonDisabled,
                ]}
                disabled={cancellingDraft || loading}
                onPress={handleCancelDraft}
              >
                <Text style={styles.secondaryButtonText}>
                  {cancellingDraft ? 'Cancelling…' : 'Cancel'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.checkoutButton,
                  ((loading || hydratingDraft) || (ipConsentText && !ipConsentChecked)) && styles.checkoutButtonDisabled,
                ]}
                disabled={loading || hydratingDraft || (ipConsentText ? !ipConsentChecked : false)}
                onPress={handleCheckout}
              >
                <Text style={styles.checkoutButtonText}>{loading ? 'Processing…' : 'Pay & Place Order'}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={[
                styles.checkoutButton,
                ((creatingDraft || hydratingDraft) || (ipConsentText && !ipConsentChecked)) && styles.checkoutButtonDisabled,
              ]}
              disabled={creatingDraft || hydratingDraft || (ipConsentText ? !ipConsentChecked : false)}
              onPress={handleCreateDraft}
            >
              <Text style={styles.checkoutButtonText}>{creatingDraft ? 'Continuing…' : 'Continue'}</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </View>

      <LegalDocumentModal
        visible={legalModalVisible}
        documents={filteredLegalDocs}
        activeDocumentId={legalModalDoc}
        onSelectDocument={(docId) => setLegalModalDoc(docId)}
        onDismiss={() => setLegalModalVisible(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  container: {
    padding: 20,
    gap: 18,
  },
  section: {
    backgroundColor: Colors.card,
    borderRadius: 12,
    padding: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  savedList: {
    gap: 8,
  },
  savedTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.dim,
  },
  savedItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  savedItemSelected: {
    borderColor: Colors.primary,
    backgroundColor: '#F3F4FF',
  },
  savedItemDisabled: {
    opacity: 0.6,
  },
  savedItemInfo: {
    flex: 1,
    gap: 2,
  },
  savedItemLine: {
    color: Colors.text,
    fontSize: 14,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Colors.bg,
    fontSize: 15,
  },
  saveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  saveRowText: {
    color: Colors.text,
    fontSize: 14,
  },
  lockNotice: { color: '#DC2626', fontSize: 13, marginBottom: 4 },
  lockNoticeMuted: { color: '#6B7280', fontSize: 12, marginBottom: 4 },
  lockBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#F3F4FF',
    marginBottom: 8,
  },
  lockBannerText: { color: Colors.text, fontSize: 13 },
  summaryList: { gap: 8 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryLabel: { color: Colors.text, fontSize: 15 },
  summaryValue: { color: Colors.text, fontSize: 15, fontWeight: '600' },
  summaryDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border, marginTop: 8, paddingTop: 8 },
  summaryTotalLabel: { fontSize: 16, fontWeight: '700' },
  summaryTotalValue: { fontSize: 18, fontWeight: '800' },
  summaryHint: { marginTop: 8, color: Colors.dim, fontSize: 12 },
  errorText: { color: Colors.error ?? '#B00020', fontSize: 13 },
  checkoutButton: {
    marginTop: 12,
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  checkoutButtonDisabled: {
    backgroundColor: '#9CA3AF',
  },
  checkoutButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  secondaryButton: {
    marginTop: 12,
    backgroundColor: Colors.accent,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  secondaryButtonDisabled: {
    opacity: 0.6,
  },
});
