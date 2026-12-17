import * as React from 'react';
import type { CartDoc, CartItem, CartSummary } from '@/lib/shopApi';
import * as api from '@/lib/shopApi';
import { cancelDraftOrder } from '@/lib/ordersApi';
import { CartContext, CartBootContext } from './CartContext';

const clearListeners = new Set<() => void>();

function subscribeToClear(listener: () => void) {
  clearListeners.add(listener);
  return () => clearListeners.delete(listener);
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<CartItem[]>([]);
  const [summary, setSummary] = React.useState<CartSummary>({
    currency: 'USD',
    subtotal: 0,
    tax: 0,
    shipping: 0,
    discount: 0,
    total: 0,
  });
  const [pricing, setPricing] = React.useState<CartDoc['pricing'] | null>(null);
  const [lockedOrderId, setLockedOrderId] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const loadingRef = React.useRef<Promise<void> | null>(null);

  React.useEffect(() => {
    const unsubscribe = subscribeToClear(() => {
      setItems([]);
      setSummary({
        currency: 'USD',
        subtotal: 0,
        tax: 0,
        shipping: 0,
        discount: 0,
        total: 0,
      });
      setPricing(null);
      setLockedOrderId(null);
      setLoaded(false);
    });
    return unsubscribe;
  }, []);

  const applyCart = React.useCallback((cart: CartDoc) => {
    setItems(cart.items || []);
    setSummary(
      cart.summary || {
        currency: 'USD',
        subtotal: 0,
        tax: 0,
        shipping: 0,
        discount: 0,
        total: 0,
      }
    );
    setPricing(cart.pricing ?? null);
    setLockedOrderId(cart.lockedOrderId ?? null);
  }, []);

  const refresh = React.useCallback(async () => {
    if (loadingRef.current) {
      return loadingRef.current;
    }
    const promise = (async () => {
      try {
        const cart = await api.getCart();
        applyCart(cart);
      } catch (err) {
        if (__DEV__) console.warn('[cart refresh failed]', err?.message || err);
      } finally {
        setLoaded(true);
        loadingRef.current = null;
      }
    })();
    loadingRef.current = promise;
    return promise;
  }, [applyCart]);

  const sync = (promise: Promise<api.CartDoc>) => {
    promise
      .then((doc) => applyCart(doc))
      .catch((err) => {
        if (__DEV__) console.warn('[cart sync failed]', err?.message || err);
      });
  };

  const ensureUnlocked = React.useCallback(async () => {
    if (!lockedOrderId) return true;
    try {
      await cancelDraftOrder({ orderId: lockedOrderId });
      await refresh();
      return true;
    } catch (err: any) {
      if (__DEV__) console.warn('[cart unlock failed]', err?.message || err);
      return false;
    }
  }, [lockedOrderId, refresh]);

  const add = (it: Omit<CartItem, 'id' | 'qty'> & { qty?: number }) => {
    ensureUnlocked().then((ok) => {
      if (!ok) return;
      setItems((prev) => {
        const found = prev.find(
          (p) =>
            p.productId === it.productId &&
            p.variant === it.variant &&
            p.assetUrl === it.assetUrl
        );
        if (found)
          return prev.map((p) =>
            p === found ? { ...p, qty: p.qty + (it.qty ?? 1) } : p
          );
        return [
          ...prev,
          {
            id: `tmp_${Date.now()}`,
            qty: it.qty ?? 1,
            price: it.price,
            productId: it.productId,
            variant: it.variant,
            title: it.title,
            assetUrl: it.assetUrl,
            metadata: it.metadata,
          },
        ];
      });
      sync(
        api.addCartItem({
          productId: it.productId,
          variant: it.variant,
          assetUrl: it.assetUrl,
          qty: it.qty,
          metadata: it.metadata,
        })
      );
    });
  };
  const inc = (id: string) => {
    ensureUnlocked().then((ok) => {
      if (!ok) return;
      const cur = items.find((i) => i.id === id)?.qty ?? 1;
      setItems((prev) =>
        prev.map((p) => (p.id === id ? { ...p, qty: cur + 1 } : p))
      );
      sync(api.setQty(id, cur + 1));
    });
  };
  const dec = (id: string) => {
    ensureUnlocked().then((ok) => {
      if (!ok) return;
      const cur = items.find((i) => i.id === id)?.qty ?? 1;
      const q = Math.max(1, cur - 1);
      setItems((prev) =>
        prev.map((p) => (p.id === id ? { ...p, qty: q } : p))
      );
      sync(api.setQty(id, q));
    });
  };
  const remove = (id: string) => {
    ensureUnlocked().then((ok) => {
      if (!ok) return;
      setItems((prev) => prev.filter((p) => p.id !== id));
      sync(api.removeItem(id));
    });
  };

  const totals = () => summary;

  const clear = React.useCallback(() => {
    setItems([]);
    setSummary({
      currency: 'USD',
      subtotal: 0,
      tax: 0,
      shipping: 0,
      discount: 0,
      total: 0,
    });
    setPricing(null);
    setLockedOrderId(null);
    setLoaded(false);
  }, []);

  const ctxValue = {
    items,
    add,
    inc,
    dec,
    remove,
    totals,
    summary,
    pricing,
    lockedOrderId,
    ready: loaded,
    refresh,
    count: items.reduce((sum, item) => sum + (item.qty ?? 1), 0),
    clear,
  };

  const bootValue = React.useMemo(
    () => ({ ready: loaded, refresh, count: ctxValue.count }),
    [loaded, refresh, ctxValue.count]
  );

  return (
    <CartContext.Provider value={ctxValue}>
      <CartBootContext.Provider value={bootValue}>
        {children}
      </CartBootContext.Provider>
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = React.useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}

export function useCartBoot() {
  const ctx = React.useContext(CartBootContext);
  if (!ctx) throw new Error('useCartBoot must be used within CartProvider');
  return ctx;
}

export function clearCartStore() {
  clearListeners.forEach((listener) => {
    try {
      listener();
    } catch (err) {
      if (__DEV__) console.warn('[cart clear listener error]', err);
    }
  });
}
