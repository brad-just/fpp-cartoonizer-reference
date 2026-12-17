import * as React from 'react';
import type { CartDoc, CartItem, CartSummary } from '@/lib/shopApi';

export type CartState = {
  items: CartItem[];
  add: (item: Omit<CartItem,'id'|'qty'> & { qty?: number }) => void;
  inc: (id: string) => void;
  dec: (id: string) => void;
  remove: (id: string) => void;
  totals: () => CartSummary;
  summary: CartSummary;
  pricing?: CartDoc['pricing'] | null;
  lockedOrderId: string | null;
  ready: boolean;
  refresh: () => Promise<void>;
  count: number;
  clear: () => void;
};

export const CartContext = React.createContext<CartState | null>(null);

export type CartBootState = {
  ready: boolean;
  refresh: () => Promise<void>;
  count: number;
};

export const CartBootContext = React.createContext<CartBootState | null>(null);
