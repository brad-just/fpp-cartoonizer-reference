import Constants from 'expo-constants';
import { buildAuthHeaders } from '../lib/session';

const API_BASE = (Constants.expoConfig as any)?.extra?.apiBase ?? '';
let lastEtag: string | null = null;
let lastData: any[] | null = null;

/**
 * Returns an array of pets. Uses ETag to avoid payloads; if the server
 * returns 304, we reuse in-memory lastData (if any) to keep UI instant.
 */
export async function list(): Promise<any[]> {
  if (!API_BASE) throw new Error('Missing API base');

  const headers: Record<string, string> = await buildAuthHeaders();
  if (lastEtag) headers['If-None-Match'] = lastEtag;

  const res = await fetch(`${API_BASE.replace(/\/+$/, '')}/pets`, {
    headers,
  });

  if (res.status === 304) {
    return lastData ?? [];
  }

  if (!res.ok) {
    throw new Error(`pets ${res.status}`);
  }

  lastEtag = res.headers.get('etag');
  const data = await res.json();
  lastData = Array.isArray(data) ? data : [];
  return lastData;
}
