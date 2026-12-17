// apps/mobile/app/_layout.tsx
import 'react-native-gesture-handler'; // (already in index.js, keep it first)
import React from 'react';
import { StyleSheet } from 'react-native';
import { Slot, useRouter } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StripeProvider } from '@stripe/stripe-react-native';
import Constants from 'expo-constants';
import { CartProvider } from '../src/stores/cart';
import { OrdersProvider } from '../src/stores/orders';
import { OrderDetailsModal } from '../src/ui/OrderDetailsModal';
import { onForcedSignOut } from '../src/lib/authEvents';


const queryClient = new QueryClient();
const publishableKey = (Constants?.expoConfig?.extra as any)?.stripePublishableKey ?? '';

function AuthRedirectListener() {
  const router = useRouter();

  React.useEffect(() => {
    return onForcedSignOut(() => {
      router.replace('/login');
    });
  }, [router]);

  return null;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.container}>
      <StripeProvider publishableKey={publishableKey}>
        <QueryClientProvider client={queryClient}>
          <OrdersProvider>
            <CartProvider>
              <AuthRedirectListener />
              <Slot />
              <OrderDetailsModal />
            </CartProvider>
          </OrdersProvider>
        </QueryClientProvider>
      </StripeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ container: { flex: 1 } });
