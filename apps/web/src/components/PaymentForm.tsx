import * as React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '@shared/ui/colors';
import { getStripeClient, type StripeClient, type StripeElements, type StripePaymentElement } from '@web/lib/stripeWeb';

export type BillingDetails = {
  name?: string;
  email?: string;
  phone?: string;
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    country?: string;
    postalCode?: string;
  };
};

export type PaymentFormProps = {
  clientSecret: string | null;
  publishableKey: string;
  billingDetails: BillingDetails | null;
  disabled?: boolean;
  onReadyChange?: (ready: boolean) => void;
  onError?: (message: string | null) => void;
  loading?: boolean;
};

export type PaymentFormHandle = {
  confirmPayment: () => Promise<{ error?: string }>;
  reset: () => void;
};

export const PaymentForm = React.forwardRef<PaymentFormHandle, PaymentFormProps>(function PaymentForm(
  { clientSecret, publishableKey, billingDetails, disabled, onReadyChange, onError, loading },
  ref
) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const stripeRef = React.useRef<StripeClient | null>(null);
  const elementsRef = React.useRef<StripeElements | null>(null);
  const elementRef = React.useRef<StripePaymentElement | null>(null);
  const [ready, setReady] = React.useState(false);
  const [loadingStripe, setLoadingStripe] = React.useState(false);
  const [stripeReady, setStripeReady] = React.useState(false);

  const destroyElement = React.useCallback(() => {
    if (elementRef.current) {
      try {
        elementRef.current.destroy();
      } catch {
        // ignore double-destroy errors
      }
    }
    elementRef.current = null;
    elementsRef.current = null;
  }, []);

  const reset = React.useCallback(() => {
    destroyElement();
    setReady(false);
    onReadyChange?.(false);
    onError?.(null);
  }, [destroyElement, onReadyChange, onError]);

  React.useEffect(() => {
    reset();
  }, [clientSecret, reset]);

  React.useEffect(() => {
    let active = true;
    if (!publishableKey) {
      onError?.('Stripe configuration missing.');
      return;
    }
    setLoadingStripe(true);
    getStripeClient(publishableKey)
      .then((client) => {
        if (!active) return;
        if (!client) {
          onError?.('Unable to load payment form.');
        }
        stripeRef.current = client;
        setStripeReady(Boolean(client));
      })
      .catch((err) => {
        if (!active) return;
        onError?.(err?.message || 'Unable to load payment form.');
      })
      .finally(() => {
        if (active) setLoadingStripe(false);
      });
    return () => {
      active = false;
    };
    return () => {
      active = false;
      setStripeReady(false);
    };
  }, [publishableKey, onError]);

  React.useEffect(() => {
    reset();
    if (!stripeReady || !stripeRef.current || !clientSecret || !billingDetails || disabled) {
      return;
    }
    const stripe = stripeRef.current;
    const address = billingDetails.address || {};
    const defaultValues = {
      billingDetails: {
        name: billingDetails.name || undefined,
        email: billingDetails.email || undefined,
        phone: billingDetails.phone || undefined,
        address: {
          line1: address.line1 || undefined,
          line2: address.line2 || undefined,
          city: address.city || undefined,
          state: address.state || undefined,
          postal_code: address.postalCode || undefined,
          country: address.country || undefined,
        },
      },
    };
    const elements = stripe.elements({
      clientSecret,
      appearance: { theme: 'flat', variables: { colorPrimary: Colors.primary } },
    });
    const paymentElement = elements.create('payment', { layout: 'tabs', defaultValues });
    elementsRef.current = elements;
    elementRef.current = paymentElement;

    paymentElement.on('ready', () => {
      setReady(true);
      onReadyChange?.(true);
    });
    paymentElement.on('change', (event) => {
      if (event.error?.message) {
        onError?.(event.error.message);
      } else {
        onError?.(null);
      }
    });

    const node = containerRef.current;
    if (node) {
      paymentElement.mount(node);
    }

    return () => {
      destroyElement();
      setReady(false);
      onReadyChange?.(false);
    };
  }, [clientSecret, billingDetails, disabled, onError, onReadyChange, reset, destroyElement, stripeReady]);

  React.useImperativeHandle(
    ref,
    () => ({
      async confirmPayment() {
        if (!stripeRef.current || !elementsRef.current || !clientSecret) {
          return { error: 'Payment form is not ready.' };
        }
        const billing = billingDetails || {};
        const address = billing.address || {};
        const result = await stripeRef.current.confirmPayment({
          elements: elementsRef.current,
          confirmParams: {
            payment_method_data: {
              billing_details: {
                name: billing.name || undefined,
                email: billing.email || undefined,
                phone: billing.phone || undefined,
                address: {
                  line1: address.line1 || undefined,
                  line2: address.line2 || undefined,
                  city: address.city || undefined,
                  state: address.state || undefined,
                  postal_code: address.postalCode || undefined,
                  country: address.country || undefined,
                },
              },
            },
          },
          redirect: 'if_required',
        });
        if (result.error) {
          return { error: result.error.message || 'Unable to process payment.' };
        }
        return {};
      },
      reset,
    }),
    [billingDetails, clientSecret, reset]
  );

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Payment Method</Text>
      <View
        ref={containerRef}
        style={[styles.elementContainer, (!ready || loadingStripe || loading) && { opacity: 0.5 }]}
      />
      {loadingStripe ? <Text style={styles.helper}>Loading Stripe…</Text> : null}
      {!clientSecret ? <Text style={styles.helper}>Waiting for payment session…</Text> : null}
      {!ready && clientSecret ? <Text style={styles.helper}>Loading secure payment form…</Text> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 12,
  },
  elementContainer: {
    minHeight: 90,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#fff',
    marginBottom: 8,
  },
  helper: {
    fontSize: 13,
    color: Colors.dim,
  },
});
