export type StripeConstructor = (key: string) => StripeClient;

export type StripeClient = {
  elements(options: { clientSecret: string; appearance?: Record<string, any> }): StripeElements;
  confirmPayment(options: StripeConfirmPaymentOptions): Promise<StripeConfirmResult>;
};

export type StripeElements = {
  create(type: 'payment', options?: { layout?: 'tabs' | 'accordion' | 'payment' }): StripePaymentElement;
};

export type StripePaymentElement = {
  mount(node: HTMLElement): void;
  destroy(): void;
  on(event: 'ready' | 'change', handler: (event: StripeChangeEvent) => void): void;
};

export type StripeChangeEvent = {
  complete: boolean;
  error?: { message?: string };
};

export type StripeConfirmPaymentOptions = {
  elements: StripeElements;
  confirmParams?: {
    payment_method_data?: {
      billing_details?: {
        name?: string;
        email?: string;
        phone?: string;
        address?: {
          line1?: string;
          line2?: string;
          city?: string;
          state?: string;
          postal_code?: string;
          country?: string;
        };
      };
    };
  };
  redirect?: 'if_required' | 'always';
};

export type StripeConfirmResult = {
  error?: { message?: string };
  paymentIntent?: { id?: string | null };
};

declare global {
  interface Window {
    Stripe?: StripeConstructor;
  }
}

let loader: Promise<StripeConstructor | null> | null = null;

function loadStripeScript() {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.Stripe) return Promise.resolve(window.Stripe);
  if (loader) return loader;
  loader = new Promise<StripeConstructor | null>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.stripe.com/v3/';
    script.async = true;
    script.onload = () => resolve(window.Stripe ?? null);
    script.onerror = () => reject(new Error('Unable to load Stripe.js'));
    document.head.appendChild(script);
  });
  return loader;
}

export async function getStripeClient(publishableKey: string): Promise<StripeClient | null> {
  if (!publishableKey) return null;
  const ctor = await loadStripeScript().catch(() => null);
  if (!ctor) return null;
  return ctor(publishableKey);
}
