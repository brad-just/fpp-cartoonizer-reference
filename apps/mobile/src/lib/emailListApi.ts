import { resolveApiBase } from './api.base';
import { buildAuthHeaders } from './session';

export async function subscribeToEmailList(email: string, source?: string): Promise<void> {
  const base = resolveApiBase();
  const res = await fetch(`${base}/email-list`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(await buildAuthHeaders()),
    },
    body: JSON.stringify({ email, source }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(detail || 'Unable to save email right now.');
  }
}
