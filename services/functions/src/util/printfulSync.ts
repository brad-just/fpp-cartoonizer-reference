import type { OrderDoc, OrderShipment } from '../db/orders';
import { mergeShipments, normalizePrintfulShipment } from '../db/orders';
import type { OrderStatus } from '../db/orders';
import type { PrintfulOrder, PrintfulShipment } from '../vendors/printful';

const STATUS_MAP: Record<string, OrderStatus> = {
  draft: 'created',
  pending: 'submitted',
  failed: 'failed',
  canceled: 'canceled',
  inprocess: 'in_fulfillment',
  onhold: 'on_hold',
  fulfilled: 'shipped',
  partial: 'in_fulfillment',
  archived: 'shipped',
};

function resolveStatus(status?: string | null): OrderStatus | undefined {
  if (!status) return undefined;
  const normalized = status.toLowerCase();
  return STATUS_MAP[normalized];
}

type ApplyOptions = {
  timelineNote?: string;
  source?: 'printful' | 'system' | 'user' | 'stripe';
  appendTimeline?: boolean;
};

function toCents(value: any): number | undefined {
  if (value === undefined || value === null) return undefined;
  const num = Number(value);
  if (!Number.isFinite(num)) return undefined;
  return Math.round(num * 100);
}

export function applyPrintfulSnapshot(
  order: OrderDoc,
  snapshot: Partial<PrintfulOrder> & { shipments?: PrintfulShipment[] },
  options: ApplyOptions = {}
): { statusChanged: boolean; mappedStatus?: OrderStatus } {
  const now = new Date().toISOString();
  const source = options.source ?? 'printful';
  const shipments = Array.isArray(snapshot.shipments)
    ? snapshot.shipments.map((shipment) => normalizePrintfulShipment(shipment)).filter(Boolean) as OrderShipment[]
    : [];

  order.printful = {
    ...(order.printful ?? {}),
    id: snapshot.id ?? order.printful?.id,
    externalId: snapshot.external_id ?? order.printful?.externalId,
    status: snapshot.status ?? order.printful?.status,
    costs: snapshot.costs
      ? {
          currency: snapshot.costs.currency ?? order.printful?.costs?.currency,
          subtotal: toCents(snapshot.costs.subtotal) ?? order.printful?.costs?.subtotal,
          shipping: toCents(snapshot.costs.shipping) ?? order.printful?.costs?.shipping,
          tax: toCents(snapshot.costs.tax) ?? order.printful?.costs?.tax,
          discount: toCents(snapshot.costs.discount) ?? order.printful?.costs?.discount,
          total: toCents(snapshot.costs.total) ?? order.printful?.costs?.total,
        }
      : order.printful?.costs,
    raw: process.env.NODE_ENV === 'production' ? undefined : snapshot,
  };

  if (shipments.length) {
    order.shipments = mergeShipments(order.shipments, shipments);
  }

  order.printfulSyncedAt = now;

  const mappedStatus = resolveStatus(snapshot.status ?? order.printful?.status);
  let statusChanged = false;
  if (mappedStatus && mappedStatus !== order.status) {
    statusChanged = true;
    order.status = mappedStatus;
  }

  if (statusChanged || options.appendTimeline) {
    const note = options.timelineNote ?? (snapshot.status ? `Printful status: ${snapshot.status}` : undefined);
    order.timeline = [...(order.timeline ?? []), { at: now, state: order.status, note, source }];
  }

  return { statusChanged, mappedStatus };
}
