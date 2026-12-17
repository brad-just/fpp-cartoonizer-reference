import type { ShippingPayload } from '@/lib/ordersApi';
import type { Order } from '@/stores/orders';

export type SavedAddressEntry = {
  orderId: string;
  shipping: ShippingPayload;
  lines: string[];
};

function normalize(value: string | undefined | null): string {
  return value ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

function buildKey(addr: ShippingPayload): string {
  return [
    normalize(addr.name),
    normalize(addr.address1),
    normalize(addr.address2),
    normalize(addr.city),
    normalize(addr.stateCode),
    normalize(addr.countryCode),
    normalize(addr.zip),
  ].join('|');
}

export function buildSavedAddresses(orders: Order[]): SavedAddressEntry[] {
  const seen = new Set<string>();
  const list: SavedAddressEntry[] = [];

  for (const order of orders) {
    const addr = order.shippingAddress;
    if (!addr || !addr.saved) continue;
    const shipping: ShippingPayload = {
      name: addr.name ?? '',
      address1: addr.address1 ?? '',
      address2: addr.address2 ?? '',
      city: addr.city ?? '',
      stateCode: addr.stateCode ?? '',
      countryCode: addr.countryCode ?? '',
      zip: addr.zip ?? '',
      phone: addr.phone ?? '',
      email: addr.email ?? '',
      saved: true,
    };
    const key = buildKey(shipping);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const lines = [
      shipping.name,
      shipping.address1,
      shipping.address2,
      `${shipping.city}, ${shipping.stateCode || shipping.countryCode} ${shipping.zip}`.replace(/\s+/g, ' ').trim(),
    ].filter((line) => line && line.trim());
    list.push({
      orderId: order.id,
      shipping,
      lines,
    });
  }

  return list;
}
