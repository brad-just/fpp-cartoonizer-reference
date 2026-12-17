import { getCosmos } from '@petapp/common';

export class CartLockedError extends Error {
  public readonly orderId?: string | null;
  constructor(orderId?: string | null) {
    super('cart_locked');
    this.name = 'CartLockedError';
    this.orderId = orderId ?? null;
  }
}

export type CartItemPrintfulMeta = {
  variantId?: number;
  files?: Array<{
    type?: string;
    placement?: string;
    orientation?: string;
    useCartAsset?: boolean;
    url?: string;
    filename?: string;
    position?: {
      area_width?: number;
      area_height?: number;
      width?: number;
      height?: number;
      top?: number;
      left?: number;
    };
  }>;
  options?: Array<{ id: string; value: string | number | boolean }>;
};

export type CartItem = {
  id: string;
  productId: string;
  variant: string;
  title: string;
  price: number;              // unitAmount in cents
  qty: number;
  assetUrl?: string;
  metadata?: {
    printful?: CartItemPrintfulMeta;
    [key: string]: any;
  } | null;
};

export type CartSummary = {
  currency: string;
  subtotal: number;
  tax: number;
  shipping: number;
  discount?: number;
  total: number;
};

export type CartPricing = {
  source?: 'catalog' | 'estimate' | 'manual';
  expiresAt?: string | null;
  printfulCost?: {
    subtotal?: number;
    shipping?: number;
    tax?: number;
    currency?: string;
    total?: number;
  } | null;
};

export type CartDoc = {
  id: string;
  accountId: string;
  items: CartItem[];
  summary: CartSummary;
  pricing?: CartPricing | null;
  paymentIntentId?: string | null;
  updatedAt: string;
  lockedOrderId?: string | null;
};

const now = () => new Date().toISOString();
const newId = () => 'ci_' + Math.random().toString(36).slice(2, 10);

function defaultSummary(currency = 'USD'): CartSummary {
  return {
    currency,
    subtotal: 0,
    tax: 0,
    shipping: 0,
    discount: 0,
    total: 0,
  };
}

function initCart(accountId: string): CartDoc {
  return {
    id: accountId,
    accountId,
    items: [],
    summary: defaultSummary(),
    pricing: null,
    paymentIntentId: null,
    updatedAt: now(),
    lockedOrderId: null,
  };
}

function recalc(doc: CartDoc | (Partial<CartDoc> & { id: string; accountId: string })): CartDoc {
  const items = Array.isArray(doc.items) ? doc.items : [];
  const existingSummary = (doc as CartDoc).summary ?? defaultSummary();
  const subtotal = items.reduce((sum, item) => sum + Math.max(0, item.price || 0) * Math.max(1, item.qty || 1), 0);
  const tax = existingSummary.tax ?? 0;
  const shipping = existingSummary.shipping ?? 0;
  const discount = existingSummary.discount ?? 0;
  const total = Math.max(0, subtotal + tax + shipping - discount);
  (doc as CartDoc).items = items;
  (doc as CartDoc).summary = {
    currency: existingSummary.currency || 'USD',
    subtotal,
    tax,
    shipping,
    discount,
    total,
  };
  return doc as CartDoc;
}

export async function getCart(accountId: string): Promise<CartDoc> {
  const { database } = await getCosmos();
  const container = database.container('carts');
  try {
    const { resource } = await container.item(accountId, accountId).read<CartDoc>();
    if (resource) {
      const cart = recalc(resource);
      cart.summary.currency = cart.summary.currency || 'USD';
      cart.lockedOrderId = cart.lockedOrderId ?? null;
      return cart;
    }
  } catch (err: any) {
    if (err?.code !== 404) throw err;
  }
  return initCart(accountId);
}

async function saveCartInternal(doc: CartDoc): Promise<CartDoc> {
  const { database } = await getCosmos();
  const container = database.container('carts');
  doc.updatedAt = now();
  recalc(doc);
  await container.items.upsert(doc as any, { disableAutomaticIdGeneration: true });
  return doc;
}

export async function saveCart(doc: CartDoc) {
  return saveCartInternal(doc);
}

export async function addItem(accountId: string, incoming: Omit<CartItem, 'id' | 'qty'> & { qty?: number }) {
  const cart = await getCart(accountId);
  if (cart.lockedOrderId) {
    throw new CartLockedError(cart.lockedOrderId);
  }
  const qty = Math.max(1, incoming.qty ?? 1);
  const price = Math.max(0, Math.round(incoming.price));

  // Match by product + variant + asset (ensures per-pet items stay separate)
  const found = cart.items.find((i) => i.productId === incoming.productId && i.variant === incoming.variant && i.assetUrl === incoming.assetUrl);

  if (found) {
    found.qty += qty;
    found.price = price; // keep price in sync with latest catalog data
    found.metadata = incoming.metadata ?? found.metadata ?? null;
    found.title = incoming.title || found.title;
  } else {
    cart.items.push({
      id: newId(),
      productId: incoming.productId,
      variant: incoming.variant,
      title: incoming.title,
      price,
      qty,
      assetUrl: incoming.assetUrl,
      metadata: incoming.metadata ?? null,
    });
  }

  cart.accountId = accountId;
  cart.pricing = cart.pricing ? { ...cart.pricing, expiresAt: null } : null; // invalidate pricing; will be recomputed at checkout
  return saveCartInternal(cart);
}

export async function setQty(accountId: string, itemId: string, qty: number) {
  const cart = await getCart(accountId);
  if (cart.lockedOrderId) {
    throw new CartLockedError(cart.lockedOrderId);
  }
  const entry = cart.items.find((i) => i.id === itemId);
  if (!entry) return cart;

  if (qty <= 0) {
    cart.items = cart.items.filter((i) => i.id !== itemId);
  } else {
    entry.qty = Math.max(1, Math.round(qty));
  }

  cart.accountId = accountId;
  cart.pricing = cart.pricing ? { ...cart.pricing, expiresAt: null } : null;
  return saveCartInternal(cart);
}

export async function removeItem(accountId: string, itemId: string) {
  return setQty(accountId, itemId, 0);
}

export async function clearCart(accountId: string) {
  const empty = initCart(accountId);
  return saveCartInternal(empty);
}

export async function setCartPaymentIntent(accountId: string, paymentIntentId: string | null) {
  const cart = await getCart(accountId);
  cart.paymentIntentId = paymentIntentId;
  return saveCartInternal(cart);
}

export async function updateCartPricing(
  accountId: string,
  pricing: CartPricing | null,
  options?: { summary?: Partial<CartSummary>; lockToOrderId?: string | null }
) {
  const cart = await getCart(accountId);
  cart.pricing = pricing;
  if (options?.summary) {
    const currentSummary = cart.summary ?? defaultSummary();
    cart.summary = {
      ...currentSummary,
      ...options.summary,
      currency: options.summary.currency || currentSummary.currency || 'USD',
    };
  }
  if (options && Object.prototype.hasOwnProperty.call(options, 'lockToOrderId')) {
    cart.lockedOrderId = options.lockToOrderId ?? null;
  }
  return saveCartInternal(cart);
}
