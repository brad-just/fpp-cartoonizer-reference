import { createHash } from 'crypto';
import type { HttpRequest, HttpResponseInit } from '@azure/functions';
import { getCosmos } from '@petapp/common';

const CONTAINER = process.env.COSMOS_RATELIMITS_CONTAINER || 'rateLimits';

export type Limit = {
  /** What is being counted, e.g. `cartoon:ip:203.0.113.7`. */
  key: string;
  max: number;
  windowSeconds: number;
};

export function limitFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? '');
  return process.env[name]?.trim() && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * The platform appends the caller's address to X-Forwarded-For, so only the last
 * entry is trustworthy. Earlier entries can be set by the caller.
 */
export function clientIp(req: HttpRequest): string {
  const last = req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || '';
  const ip = last.startsWith('[') ? last.slice(1, last.indexOf(']')) : last.replace(/^([^:]+):\d+$/, '$1');
  return ip || 'unknown';
}

async function increment(id: string, ttl: number): Promise<number> {
  const { database } = await getCosmos();
  const container = database.container(CONTAINER);
  const patch = () => container.item(id, id).patch<{ count: number }>([{ op: 'incr', path: '/count', value: 1 }]);
  try {
    return (await patch()).resource!.count;
  } catch (err: any) {
    if (err?.code !== 404) throw err;
  }
  try {
    await container.items.create({ id, count: 1, ttl });
    return 1;
  } catch (err: any) {
    if (err?.code !== 409) throw err;
    return (await patch()).resource!.count;
  }
}

/**
 * Counts this request against each limit in order and stops at the first one
 * exceeded, so a blocked caller does not use up the shared limits after it.
 * Returns the response to send when refused, or null when allowed. If the
 * counters cannot be read or written, the request is refused.
 */
export async function enforceLimits(limits: Limit[]): Promise<HttpResponseInit | null> {
  const now = Math.floor(Date.now() / 1000);
  try {
    for (const { key, max, windowSeconds } of limits) {
      const window = Math.floor(now / windowSeconds);
      const id = createHash('sha256').update(`${key}:${windowSeconds}:${window}`).digest('hex');
      if ((await increment(id, windowSeconds * 2)) > max) {
        const retryAfter = (window + 1) * windowSeconds - now;
        return { status: 429, headers: { 'retry-after': String(retryAfter) }, jsonBody: { error: 'rate_limited', retryAfter } };
      }
    }
    return null;
  } catch (err: any) {
    console.error('[rateLimit] counter store failed', err?.message || err);
    return { status: 503, jsonBody: { error: 'rate_limit_unavailable' } };
  }
}
