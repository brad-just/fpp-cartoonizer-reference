import { checkWebhookAuth } from '../../src/util/webhookAuth';

const request = (query: Record<string, string> = {}, headers: Record<string, string> = {}) =>
  ({ query: new Map(Object.entries(query)), headers: new Map(Object.entries(headers)) }) as any;

const config = (token: string | null, secret: string | null) => ({ token, secret, signatureHeader: 'x-sig' });

describe('checkWebhookAuth', () => {
  it('refuses everything when nothing is configured', () => {
    expect(checkWebhookAuth(request({ token: 'anything' }), config(null, null))).toEqual({
      ok: false,
      reason: 'not_configured',
    });
  });

  it('checks the token', () => {
    expect(checkWebhookAuth(request(), config('t', null)).reason).toBe('token_missing');
    expect(checkWebhookAuth(request({ token: 'no' }), config('t', null)).reason).toBe('token_mismatch');
    expect(checkWebhookAuth(request({ token: 't' }), config('t', null)).ok).toBe(true);
  });

  it('also checks the secret when one is configured', () => {
    expect(checkWebhookAuth(request({ token: 't' }), config('t', 's')).reason).toBe('signature_missing');
    expect(checkWebhookAuth(request({}, { 'x-sig': 'no' }), config(null, 's')).reason).toBe('signature_mismatch');
    expect(checkWebhookAuth(request({}, { 'x-sig': 's' }), config(null, 's')).ok).toBe(true);
  });
});
