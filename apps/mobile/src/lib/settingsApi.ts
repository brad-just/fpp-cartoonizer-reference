import { resolveApiBase } from './api.base';
import { buildAuthHeaders } from './session';

type SupportResponse = {
  supportEmail?: string | null;
};

async function headersBase() {
  return {
    'content-type': 'application/json',
    ...(await buildAuthHeaders()),
  };
}

function apiUrl(path: string): string {
  const base = resolveApiBase();
  if (!base) throw new Error('Missing apiBase (expo.extra.apiBase)');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalized}`;
}

export async function fetchSupportContact(): Promise<{ supportEmail: string | null }> {
  const res = await fetch(apiUrl('/settings/support'), {
    method: 'GET',
    headers: await headersBase(),
    cache: 'no-store' as any,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || `settings_support ${res.status}`);
  }
  const data = ((await res.json().catch(() => ({}))) ?? {}) as SupportResponse;
  const supportEmail = typeof data?.supportEmail === 'string' && data.supportEmail.trim() ? data.supportEmail.trim() : null;
  return { supportEmail };
}
