import { Shippo } from 'shippo';
import type { InvocationContext } from '@azure/functions';
import type { OrderDoc, OrderShipment } from '../db/orders';

const apiKey = process.env.SHIPPO_API_KEY;

let shippoClient: Shippo | null = null;

const SHIPPO_CARRIER_ALIASES: Record<string, string> = {
  DHLGLOBALMAIL: 'dhl_ecommerce',
  DHLGLOBALMAILPARCELEXPEDITED: 'dhl_ecommerce',
  DHLGLOBALMAILPARCELSTANDARD: 'dhl_ecommerce',
  DHL: 'dhl_express',
  FEDEX: 'fedex',
  UPS: 'ups',
  USPS: 'usps',
  ROYALMAIL: 'royal_mail',
  CANADAPOST: 'canada_post',
  AUSTRALIAPOST: 'australia_post',
  DEUTSCHEPOST: 'deutsche_post',
  POSTNL: 'post_nl',
  SWISSPOST: 'swiss_post',
};

function getClient(): Shippo {
  if (!apiKey) {
    throw new Error('SHIPPO_API_KEY is not configured');
  }
  if (!shippoClient) {
    shippoClient = new Shippo({
      apiKeyHeader: apiKey,
    });
  }
  return shippoClient;
}

function normalizeCarrierCode(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function resolveShippoCarrier(carrierRaw: string, service?: string): string | null {
  if (!carrierRaw) return null;
  const normalized = normalizeCarrierCode(carrierRaw);
  if (!normalized) return null;

  const mapped = SHIPPO_CARRIER_ALIASES[normalized];
  if (mapped) return mapped;

  if (normalized.startsWith('DHL') && service) {
    const serviceNormalized = normalizeCarrierCode(service);
    if (serviceNormalized.includes('GLOBALMAIL')) return 'dhl_ecommerce';
    if (serviceNormalized.includes('ECOMMERCE')) return 'dhl_ecommerce';
    if (serviceNormalized.includes('EXPRESS')) return 'dhl_express';
  }

  return carrierRaw.trim().toLowerCase().replace(/\s+/g, '');
}

export async function createTracking(options: {
  carrier: string;
  trackingNumber: string;
  metadata?: Record<string, any> | string;
}) {
  const client = getClient();
  const payload: Record<string, any> = {
    carrier: options.carrier,
    trackingNumber: options.trackingNumber,
    tracking_number: options.trackingNumber,
  };
  if (options.metadata) {
    if (typeof options.metadata === 'string') {
      payload.metadata = options.metadata;
    } else {
      try {
        payload.metadata = JSON.stringify(options.metadata);
      } catch {
        payload.metadata = options.metadata;
      }
    }
  }
  return client.trackingStatus.create(payload as any);
}

export async function getTracking(options: { carrier: string; trackingNumber: string }) {
  const client = getClient();
  return client.trackingStatus.get(options.carrier, options.trackingNumber);
}

export function parseTrackingResponse(response: any): {
  shippoData: NonNullable<OrderShipment['shippo']>;
  estimatedDelivery?: string;
} {
  const statusObj = response?.trackingStatus ?? response?.tracking_status ?? {};
  const substatusObj = statusObj?.substatus ?? {};
  const locationObj = statusObj?.location ?? {};

  const status = statusObj?.status ? String(statusObj.status).toUpperCase() : undefined;
  const statusDateRaw = statusObj?.statusDate ?? statusObj?.status_date;
  const etaRaw = response?.eta ?? statusObj?.eta ?? statusObj?.estimatedDelivery;
  const trackingNumber = response?.trackingNumber ?? response?.tracking_number ?? response?.tracking_number_local ?? undefined;

  const shippoData: NonNullable<OrderShipment['shippo']> = {
    objectId: response?.objectId ?? response?.object_id ?? response?.id,
    status,
    substatus:
      typeof substatusObj === 'string'
        ? substatusObj
        : substatusObj?.code ?? substatusObj?.text ?? undefined,
    statusDate: statusDateRaw ? new Date(statusDateRaw).toISOString() : undefined,
    eta: etaRaw ? new Date(etaRaw).toISOString() : undefined,
    trackingNumber,
    location: {
      city: locationObj?.city ?? undefined,
      state: locationObj?.state ?? undefined,
      zip: locationObj?.zip ?? undefined,
      country: locationObj?.country ?? undefined,
    },
    raw: response,
  };

  return { shippoData, estimatedDelivery: shippoData.eta };
}

export async function createReturnLabel(input: {
  orderId: string;
  accountId: string;
  returnId: string;
  addressFrom: AddressInput;
  addressTo: AddressInput;
  parcel: ParcelInput;
}): Promise<ReturnLabelResult> {
  const client = getClient();
  const metadata = buildReturnMetadata(input);
  const shipment = await client.shipments.create({
    addressFrom: toShippoAddress(input.addressFrom),
    addressTo: toShippoAddress(input.addressTo),
    parcels: [toShippoParcel(input.parcel)],
    extra: {
      isReturn: true,
    },
    metadata,
  } as any);

  const rates = shipment?.rates ?? [];
  const firstRate = rates[0];
  if (!firstRate) {
    throw new Error('shippo_no_rates');
  }

  const transaction = await client.transactions.create({
    rate: firstRate.objectId,
    async: false,
    labelFileType: 'PDF',
    metadata,
  } as any);

  if (transaction.status !== 'SUCCESS') {
    throw new Error(`shippo_transaction_failed:${transaction.status}`);
  }

  const labelUrl =
    (transaction as any)?.labelUrl ??
    (transaction as any)?.label_url ??
    (transaction as any)?.label_file ??
    '';

  return {
    labelUrl,
    trackingNumber:
      transaction.trackingNumber ??
      (transaction as any)?.tracking_number ??
      (transaction as any)?.tracking_number_local ??
      '',
    carrier:
      typeof transaction.rate === 'object'
        ? (transaction.rate.provider ?? (transaction.rate as any).carrier ?? undefined)
        : undefined,
    shippoObjectId: transaction.objectId ?? undefined,
  };
}

type AddressInput = {
  name?: string;
  company?: string;
  street1: string;
  street2?: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  phone?: string;
  email?: string;
};

type ParcelInput = {
  length: number;
  width: number;
  height: number;
  distanceUnit?: 'in' | 'cm';
  weight: number;
  massUnit?: 'lb' | 'kg' | 'oz' | 'g';
};

type ReturnLabelResult = {
  labelUrl: string;
  trackingNumber: string;
  carrier?: string;
  shippoObjectId?: string;
};

function buildReturnMetadata(input: { accountId: string; orderId: string; returnId: string }): string {
  const sanitize = (value: string | undefined) =>
    (value ?? '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24);
  const segments = ['ret'];
  const order = sanitize(input.orderId);
  const ret = sanitize(input.returnId);
  if (order) segments.push(order);
  if (ret) segments.push(ret);
  let metadata = segments.join('|');
  if (metadata.length > 100) {
    metadata = metadata.slice(0, 100);
  }
  return metadata;
}

function toShippoAddress(address: AddressInput) {
  return {
    name: address.name,
    company: address.company,
    street1: address.street1,
    street2: address.street2,
    city: address.city,
    state: address.state,
    zip: address.zip,
    country: address.country,
    phone: address.phone,
    email: address.email,
  };
}

function toShippoParcel(parcel: ParcelInput) {
  return {
    length: parcel.length != null ? String(parcel.length) : undefined,
    width: parcel.width != null ? String(parcel.width) : undefined,
    height: parcel.height != null ? String(parcel.height) : undefined,
    distanceUnit: parcel.distanceUnit ?? 'in',
    weight: parcel.weight != null ? String(parcel.weight) : undefined,
    massUnit: parcel.massUnit ?? 'lb',
  };
}

export async function ensureShippoTracking(order: OrderDoc, ctx?: InvocationContext): Promise<boolean> {
  if (!process.env.SHIPPO_API_KEY) return false;
  if (!order.shipments?.length) return false;

  let updated = false;

  for (const shipment of order.shipments) {
    if (!shipment) continue;
    const carrierRaw = shipment.carrier?.trim();
    const trackingNumber = shipment.trackingNumber?.trim();
    if (!carrierRaw || !trackingNumber) continue;
    if (shipment.shippo?.objectId) continue;

    const carrier = resolveShippoCarrier(carrierRaw, shipment.service);
    if (!carrier) continue;

    try {
      const previousStatus = shipment.shippo?.status;
      let response: any;
      const metadata = new URLSearchParams({
        o: order.id,
        a: order.accountId,
      }).toString();
      try {
        response = await createTracking({
          carrier,
          trackingNumber,
          metadata,
        });
      } catch (err: any) {
        const statusCode = err?.status ?? err?.statusCode ?? err?.response?.status;
        const message = err?.message ?? '';
        if (statusCode === 409 || /already exists/i.test(message || '')) {
          response = await getTracking({ carrier, trackingNumber });
        } else {
          ctx?.error?.('[shippo] register tracking failed', {
            orderId: order.id,
            carrier,
            carrierRaw,
            service: shipment.service,
            trackingNumber,
            message,
          });
          continue;
        }
      }

      const parsed = parseTrackingResponse(response);
      shipment.shippo = parsed.shippoData;
      if (parsed.estimatedDelivery) {
        shipment.estimatedDelivery = parsed.estimatedDelivery;
      }
      updated = true;

      if (!order.timeline) order.timeline = [];

      if (shipment.shippo?.status && shipment.shippo.status !== previousStatus) {
        order.timeline.push({
          at: new Date().toISOString(),
          state: order.status,
          source: 'system',
          note: `Carrier update: ${shipment.shippo.status}`,
        });
      }

      if (shipment.shippo?.status === 'DELIVERED' && previousStatus !== 'DELIVERED') {
        const deliveredAt = shipment.shippo.statusDate || new Date().toISOString();
        shipment.deliveredAt = deliveredAt;
        if (!order.deliveredAt) {
          order.deliveredAt = deliveredAt;
        }
        const allDelivered = order.shipments?.every((s) => s?.shippo?.status === 'DELIVERED');
        if (allDelivered) {
          order.status = 'delivered';
          if (!order.timeline) order.timeline = [];
          order.timeline.push({
            at: deliveredAt,
            state: 'delivered',
            source: 'system',
            note: 'All shipments delivered',
          });
        }
      }
    } catch (err: any) {
      ctx?.error?.('[shippo] unexpected error registering tracking', err?.message || err);
    }
  }

  return updated;
}

export type ShippoTrackingStatus = {
  status?: string | null;
  substatus?: { code?: string | null; text?: string | null } | null;
  statusDate?: string | null;
  location?: {
    city?: string | null;
    state?: string | null;
    zip?: string | null;
    country?: string | null;
  } | null;
};
