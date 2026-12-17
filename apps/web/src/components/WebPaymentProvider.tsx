import * as React from 'react';

type ContextValue = {
  publishableKey: string;
};

const PaymentContext = React.createContext<ContextValue>({ publishableKey: '' });

export function WebPaymentProvider({ publishableKey, children }: { publishableKey: string; children: React.ReactNode }) {
  const value = React.useMemo(() => ({ publishableKey }), [publishableKey]);
  return <PaymentContext.Provider value={value}>{children}</PaymentContext.Provider>;
}

export function useWebPaymentConfig() {
  return React.useContext(PaymentContext);
}
