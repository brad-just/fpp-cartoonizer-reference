import type { OrderDoc } from '../db/orders';

const RETURN_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export const RETURN_REASONS = [
  'The product is damaged',
  'I no longer want the product',
  'The product is different from what I expected',
];

export type ReturnItem = { lineItemId: string; quantity: number; note?: string };

/**
 * Returns the items to record, or throws with an error code. A return label costs
 * money, so this has to pass before one is bought.
 */
export function checkReturnEligibility(
  order: OrderDoc,
  payload: { reason: string; items: ReturnItem[]; attachments?: unknown[] }
): ReturnItem[] {
  if (!order.paymentIntentId || order.status === 'canceled') {
    throw new Error('return_order_not_paid');
  }

  const deliveredAt = order.deliveredAt || inferDeliveredAt(order);
  if (!deliveredAt) {
    throw new Error('return_not_delivered');
  }
  const deliveredDate = new Date(deliveredAt).getTime();
  if (!Number.isFinite(deliveredDate) || Date.now() - deliveredDate > RETURN_WINDOW_MS) {
    throw new Error('return_window_expired');
  }

  if (!payload.items?.length) {
    throw new Error('return_items_required');
  }

  const reason = payload.reason?.trim();
  if (!RETURN_REASONS.includes(reason)) {
    throw new Error('invalid_return_reason');
  }

  const attachments = Array.isArray(payload.attachments) ? payload.attachments.filter(Boolean) : [];
  if (reason === 'The product is damaged' && (attachments.length < 1 || attachments.length > 3)) {
    throw new Error('damage_evidence_required');
  }

  const lineItemMap = new Map(order.lineItems.map((item) => [item.id, item]));
  const remaining = new Map(order.lineItems.map((item) => [item.id, item.qty]));
  for (const existing of order.returns ?? []) {
    if (existing.status === 'canceled') continue;
    for (const line of existing.items ?? []) {
      const current = remaining.get(line.lineItemId);
      if (current !== undefined) {
        remaining.set(line.lineItemId, Math.max(0, current - Math.max(0, line.quantity)));
      }
    }
  }
  const beforeRequest = new Map(remaining);

  const items = payload.items.map((item) => {
    const lineItem = lineItemMap.get(item.lineItemId);
    if (!lineItem) {
      throw new Error(`line_item_not_found:${item.lineItemId}`);
    }
    const quantity = Math.max(1, Math.floor(Number(item.quantity) || 1));
    if (quantity > lineItem.qty) {
      throw new Error(`invalid_return_quantity:${item.lineItemId}`);
    }
    const left = remaining.get(item.lineItemId) ?? 0;
    if (quantity > left) {
      throw new Error(`return_quantity_exceeded:${item.lineItemId}`);
    }
    remaining.set(item.lineItemId, left - quantity);
    return { lineItemId: item.lineItemId, quantity, note: item.note };
  });

  if (order.lineItems.length <= 1) {
    const original = order.lineItems[0];
    const fullQty = beforeRequest.get(original.id) ?? original.qty;
    if (items.length !== 1 || items[0].quantity !== fullQty) {
      throw new Error('return_full_quantity_required');
    }
  }

  return items;
}

function inferDeliveredAt(order: OrderDoc): string | null {
  const delivered = order.shipments
    ?.map((s) => s?.deliveredAt || s?.shippo?.statusDate)
    .filter(Boolean)
    .sort();
  return delivered?.[0] ?? null;
}
