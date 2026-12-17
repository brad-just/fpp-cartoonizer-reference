import * as React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert, TextInput, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { useCart } from '@shared/stores/cart';
import { useOrders, normalizeOrder } from '@shared/stores/orders';
import { Colors } from '@shared/ui/colors';
import { createPaymentIntent, type PaymentIntentInit } from '@shared/lib/shopApi';
import { submitOrder, createDraftOrder, cancelDraftOrder, type ShippingPayload } from '@shared/lib/ordersApi';
import { PaymentForm, type PaymentFormHandle } from '@web/components/PaymentForm';
import { useWebPaymentConfig } from '@web/components/WebPaymentProvider';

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

const COUNTRY_OPTIONS = [{ code: 'US', label: 'US' }];

export default function CheckoutWebScreen() {
  const router = useRouter();
  const { publishableKey } = useWebPaymentConfig();
  const { items, totals, refresh, lockedOrderId } = useCart();
  const { addOrder } = useOrders();
  const { width } = useWindowDimensions();
  const isNarrow = width < 900;
  const [shipping, setShipping] = React.useState(initialShipping);
  const [draftOrder, setDraftOrder] = React.useState<any | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [paymentIntent, setPaymentIntent] = React.useState<PaymentIntentInit | null>(null);
  const paymentRef = React.useRef<PaymentFormHandle>(null);
  const [paymentReady, setPaymentReady] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [paymentLoading, setPaymentLoading] = React.useState(false);
  const [paymentStage, setPaymentStage] = React.useState(false);
  const [continuing, setContinuing] = React.useState(false);
  const [countryMenuOpen, setCountryMenuOpen] = React.useState(false);
  const activeOrderId = lockedOrderId || draftOrder?.id || null;

  const billingDetails = React.useMemo(
    () => ({
      name: shipping.name,
      email: shipping.email,
      phone: shipping.phone,
      address: {
        line1: shipping.address1,
        line2: shipping.address2,
        city: shipping.city,
        state: shipping.stateCode,
        postalCode: shipping.zip,
        country: shipping.countryCode,
      },
    }),
    [shipping]
  );

  const ensureDraft = React.useCallback(async () => {
    if (lockedOrderId) return lockedOrderId;
    const response = await createDraftOrder({ shipping, contentIpAcceptance: undefined });
    setDraftOrder(response.order);
    await refresh().catch(() => {});
    return response.order.id;
  }, [lockedOrderId, refresh, shipping]);

  const ensurePayment = React.useCallback(async () => {
    if (paymentIntent?.clientSecret) return paymentIntent;
    setPaymentLoading(true);
    try {
      const intent = await createPaymentIntent({ customerEmail: shipping.email || undefined });
      if (!intent?.clientSecret) {
        throw new Error('Unable to create payment session.');
      }
      setPaymentIntent(intent);
      return intent;
    } catch (err: any) {
      setError(err?.message || 'Unable to load payment form.');
      throw err;
    } finally {
      setPaymentLoading(false);
    }
  }, [paymentIntent, shipping.email]);

  const handleCheckout = React.useCallback(async () => {
    if (!items.length) {
      Alert.alert('Cart empty', 'Add items before checking out.');
      return;
    }
    try {
      setLoading(true);
      const orderId = await ensureDraft();
      const intent = await ensurePayment();
      if (!publishableKey) throw new Error('Missing Stripe key.');
      const paymentResult = await paymentRef.current?.confirmPayment();
      if (paymentResult?.error) throw new Error(paymentResult.error);
      const orderDoc = await submitOrder({
        paymentIntentId: intent.paymentIntentId,
        orderId,
        shipping: undefined,
      });
      const normalized = normalizeOrder(orderDoc);
      addOrder(normalized);
      await refresh().catch(() => {});
      router.replace({ pathname: '/order-receipt', params: { orderId: normalized.id } });
    } catch (err: any) {
      console.error('[checkout web] failed', err);
      Alert.alert('Checkout failed', err?.message || 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [items.length, ensureDraft, ensurePayment, publishableKey, addOrder, refresh, router]);

  const validateShipping = React.useCallback(() => {
    if (!shipping.name.trim()) return 'Name is required.';
    if (!shipping.address1.trim()) return 'Address line 1 is required.';
    if (!shipping.city.trim()) return 'City is required.';
    if (!shipping.stateCode.trim()) return 'State/Province is required.';
    if (!shipping.zip.trim()) return 'ZIP/Postal code is required.';
    if (!shipping.countryCode.trim()) return 'Country is required.';
    if (!COUNTRY_OPTIONS.some((option) => option.code === shipping.countryCode)) return 'Select a valid country.';
    return null;
  }, [shipping]);

  const handleContinueToPayment = React.useCallback(async () => {
    setError(null);
    const err = validateShipping();
    if (err) {
      setError(err);
      return;
    }
    if (!items.length) {
      setError('Cart empty.');
      return;
    }
    if (!publishableKey) {
      setError('Missing Stripe configuration.');
      return;
    }
    setContinuing(true);
    setPaymentReady(false);
    try {
      await ensureDraft();
      const intent = await ensurePayment();
      if (!intent?.clientSecret) {
        throw new Error('Payment session missing. Please try again.');
      }
      setPaymentStage(true);
    } catch (e: any) {
      setError(e?.message || 'Unable to continue to payment.');
    } finally {
      setContinuing(false);
    }
  }, [ensureDraft, ensurePayment, items.length, publishableKey, validateShipping]);

  const handleCancelDraft = React.useCallback(async () => {
    if (!activeOrderId) return;
    try {
      setLoading(true);
      await cancelDraftOrder({ orderId: activeOrderId });
      setDraftOrder(null);
      setPaymentIntent(null);
      setPaymentStage(false);
      setPaymentReady(false);
      setError(null);
      await refresh().catch(() => {});
    } catch (err: any) {
      Alert.alert('Cancel failed', err?.message || 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [activeOrderId, refresh]);

  const summary = totals();
  const shippingTaxCalculated = (summary.shipping ?? 0) > 0 || (summary.tax ?? 0) > 0;

  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Text style={styles.title}>Checkout</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={[styles.layout, isNarrow && styles.layoutNarrow]}>
        <View style={[styles.columnLeft, isNarrow && styles.columnLeftNarrow]}>
          <Text style={styles.sectionTitle}>Shipping</Text>
          {renderInput('Full name', shipping.name, (text) => setShipping({ ...shipping, name: text }))}
          {renderInput('Email', shipping.email, (text) => setShipping({ ...shipping, email: text }))}
          {renderInput('Phone', shipping.phone, (text) => setShipping({ ...shipping, phone: text }))}
          {renderInput('Address line 1', shipping.address1, (text) => setShipping({ ...shipping, address1: text }))}
          {renderInput('Address line 2', shipping.address2 ?? '', (text) => setShipping({ ...shipping, address2: text }))}
          <View style={styles.rowInputs}>
            {renderInput('City', shipping.city, (text) => setShipping({ ...shipping, city: text }), styles.half)}
            {renderInput('State', shipping.stateCode ?? '', (text) => setShipping({ ...shipping, stateCode: text }), styles.half)}
          </View>
          <View style={styles.rowInputs}>
            <SelectInput
              label="Country"
              value={shipping.countryCode}
              options={COUNTRY_OPTIONS}
              open={countryMenuOpen}
              onToggle={() => setCountryMenuOpen((prev) => !prev)}
              onSelect={(code) => {
                setShipping({ ...shipping, countryCode: code });
                setCountryMenuOpen(false);
              }}
              containerStyle={styles.half}
            />
            {renderInput('ZIP', shipping.zip, (text) => setShipping({ ...shipping, zip: text }), styles.half)}
          </View>
        </View>
        <View style={[styles.columnRight, isNarrow && styles.columnRightNarrow]}>
          <View style={styles.summaryCard}>
            <Text style={styles.sectionTitle}>Summary</Text>
            <SummaryRow label="Items" value={`${items.length}`} />
            <SummaryRow label="Subtotal" value={formatMoney(summary.subtotal)} />
            <SummaryRow label="Shipping" value={formatMoney(summary.shipping ?? 0)} />
            <SummaryRow label="Tax" value={formatMoney(summary.tax ?? 0)} />
            <SummaryRow label="Total" value={formatMoney(summary.total ?? summary.subtotal)} bold />
            {!shippingTaxCalculated ? (
              <Text style={styles.summaryHint}>Shipping & tax are calculated after you confirm your address.</Text>
            ) : null}
          </View>
          {paymentStage ? (
            <>
              {paymentIntent?.clientSecret ? (
                <PaymentForm
                  ref={paymentRef}
                  clientSecret={paymentIntent.clientSecret}
                  publishableKey={publishableKey}
                  billingDetails={billingDetails}
                  onReadyChange={setPaymentReady}
                  onError={setError}
                  loading={paymentLoading}
                />
              ) : (
                <Text style={styles.helper}>Preparing payment session…</Text>
              )}
              <TouchableOpacity
                style={[styles.primary, (!paymentReady || loading) && { opacity: 0.6 }]}
                onPress={handleCheckout}
                disabled={!paymentReady || loading}
              >
                <Text style={styles.primaryText}>{loading ? 'Processing…' : 'Pay & Place Order'}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={[styles.primary, continuing && { opacity: 0.6 }]}
              onPress={handleContinueToPayment}
              disabled={continuing}
            >
              <Text style={styles.primaryText}>{continuing ? 'Preparing…' : 'Continue to Payment'}</Text>
            </TouchableOpacity>
          )}
          {activeOrderId ? (
            <TouchableOpacity style={[styles.cancelPrimary, continuing && { opacity: 0.6 }]} onPress={handleCancelDraft}>
              <Text style={styles.cancelPrimaryText}>Cancel</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.secondary} onPress={() => router.push('/cart')}>
            <Text style={styles.secondaryText}>Back to Cart</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
}

function renderInput(label: string, value: string, onChange: (text: string) => void, containerStyle?: any) {
  return (
    <View style={[styles.inputGroup, containerStyle]}> 
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput style={styles.inputBox} value={value} onChangeText={onChange} placeholder={label} placeholderTextColor={Colors.dim} />
    </View>
  );
}

type SelectOption = { code: string; label: string };

function SelectInput({
  label,
  value,
  options,
  open,
  onToggle,
  onSelect,
  containerStyle,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  open: boolean;
  onToggle: () => void;
  onSelect: (code: string) => void;
  containerStyle?: any;
}) {
  const selected = options.find((option) => option.code === value);
  const displayValue = selected?.label ?? 'Select country';

  return (
    <View style={[styles.inputGroup, containerStyle]}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TouchableOpacity style={styles.selectBox} onPress={onToggle} accessibilityRole="button">
        <Text style={value ? styles.selectText : styles.selectPlaceholder}>{displayValue}</Text>
        <Text style={styles.selectCaret}>v</Text>
      </TouchableOpacity>
      {open ? (
        <View style={styles.selectMenu}>
          {options.map((option) => {
            const isSelected = option.code === value;
            return (
              <TouchableOpacity
                key={option.code}
                style={[styles.selectOption, isSelected && styles.selectOptionSelected]}
                onPress={() => onSelect(option.code)}
              >
                <Text style={styles.selectOptionText}>{option.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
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

function formatMoney(value: number) {
  return `$${((value ?? 0) / 100).toFixed(2)}`;
}

const styles = StyleSheet.create({
  wrap: {
    paddingBottom: 48,
    paddingTop: 16,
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
    gap: 16,
  },
  columnLeft: {
    flex: 1,
    minWidth: 320,
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    marginHorizontal: 12,
    marginBottom: 24,
  },
  columnLeftNarrow: {
    width: '100%',
    minWidth: 0,
    marginHorizontal: 0,
  },
  columnRight: {
    width: 420,
    marginHorizontal: 12,
    marginBottom: 24,
  },
  columnRightNarrow: {
    width: '100%',
    marginHorizontal: 0,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
  },
  inputGroup: {
    marginBottom: 12,
  },
  inputLabel: {
    color: Colors.dim,
    marginBottom: 4,
  },
  inputBox: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 12,
    color: Colors.text,
  },
  selectBox: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
  },
  selectText: {
    color: Colors.text,
    fontWeight: '500',
  },
  selectPlaceholder: {
    color: Colors.dim,
  },
  selectCaret: {
    color: Colors.dim,
    marginLeft: 8,
  },
  selectMenu: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  selectOption: {
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  selectOptionSelected: {
    backgroundColor: '#f3f4f6',
  },
  selectOptionText: {
    color: Colors.text,
  },
  rowInputs: {
    flexDirection: 'row',
    marginHorizontal: -6,
  },
  half: {
    flex: 1,
    paddingHorizontal: 6,
  },
  summaryCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    marginBottom: 16,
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
  summaryHint: {
    color: Colors.dim,
    fontSize: 13,
    marginTop: 6,
  },
  primary: {
    backgroundColor: Colors.primary,
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    marginTop: 12,
  },
  primaryText: {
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
  secondary: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 12,
  },
  secondaryText: {
    color: Colors.dim,
    fontWeight: '600',
  },
  error: {
    color: Colors.error ?? '#b00020',
  },
  cancelBtn: {
    marginTop: 8,
  },
  cancelText: {
    color: '#FF8C42', // brand orange
  },
});
