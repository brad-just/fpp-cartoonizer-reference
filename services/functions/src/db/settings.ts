import { getContainers } from '@petapp/common';

export type BusinessSettingsDoc = {
  id: string;
  returnAddress?: Address;
  returnParcel?: ParcelTemplate;
};

export type Address = {
  name: string;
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

export type ParcelTemplate = {
  length: number;
  width: number;
  height: number;
  distanceUnit?: 'in' | 'cm';
  weight: number;
  massUnit?: 'lb' | 'kg';
};

let cached: BusinessSettingsDoc | null = null;
let lastFetched = 0;

const CACHE_TTL_MS = 60 * 1000;

export async function getBusinessSettings(): Promise<BusinessSettingsDoc | null> {
  const now = Date.now();
  if (cached && now - lastFetched < CACHE_TTL_MS) {
    return cached;
  }

  const { settings } = await getContainers();
  try {
    const { resource } = await settings.item('business', 'business').read<BusinessSettingsDoc>();
    cached = resource ?? null;
    lastFetched = now;
    return cached;
  } catch (err: any) {
    if (err?.code === 404) {
      cached = null;
      lastFetched = now;
      return null;
    }
    throw err;
  }
}
