import { createHash, timingSafeEqual } from 'crypto';
import type { HttpRequest } from '@azure/functions';

export type WebhookCheck = { ok: boolean; reason?: string };

const digest = (value: string) => createHash('sha256').update(value).digest();
const matches = (supplied: string, expected: string) => timingSafeEqual(digest(supplied.trim()), digest(expected));

/**
 * Checks a webhook's shared token and/or secret header. Every configured value
 * must match, and a webhook with neither configured is refused.
 */
export function checkWebhookAuth(
  req: HttpRequest,
  config: { token: string | null; secret: string | null; signatureHeader: string }
): WebhookCheck {
  const { token, secret, signatureHeader } = config;
  if (!token && !secret) return { ok: false, reason: 'not_configured' };

  if (token) {
    const supplied = req.query.get('token') || req.headers.get('x-webhook-token');
    if (!supplied) return { ok: false, reason: 'token_missing' };
    if (!matches(supplied, token)) return { ok: false, reason: 'token_mismatch' };
  }

  if (secret) {
    const header =
      req.headers.get(signatureHeader) || req.headers.get('x-signature') || req.headers.get('authorization');
    if (!header) return { ok: false, reason: 'signature_missing' };
    if (!matches(header, secret)) return { ok: false, reason: 'signature_mismatch' };
  }

  return { ok: true };
}
