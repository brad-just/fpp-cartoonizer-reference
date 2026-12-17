const counts = new Map<string, number>();
let failing = false;

jest.mock('@petapp/common', () => ({
  getCosmos: async () => {
    if (failing) throw new Error('cosmos down');
    return {
      database: {
        container: () => ({
          item: (id: string) => ({
            patch: async () => {
              if (!counts.has(id)) throw Object.assign(new Error('missing'), { code: 404 });
              counts.set(id, counts.get(id)! + 1);
              return { resource: { count: counts.get(id) } };
            },
          }),
          items: { create: async (doc: { id: string; count: number }) => counts.set(doc.id, doc.count) },
        }),
      },
    };
  },
}));

import { clientIp, enforceLimits, limitFromEnv } from '../../src/util/rateLimit';

const request = (forwardedFor?: string) =>
  ({ headers: new Map(forwardedFor ? [['x-forwarded-for', forwardedFor]] : []) }) as any;

describe('rate limits', () => {
  beforeEach(() => {
    counts.clear();
    failing = false;
  });

  it('refuses with 429 once a limit is exceeded', async () => {
    const limits = [{ key: 'a', max: 2, windowSeconds: 3600 }];
    expect(await enforceLimits(limits)).toBeNull();
    expect(await enforceLimits(limits)).toBeNull();
    expect(await enforceLimits(limits)).toMatchObject({ status: 429, jsonBody: { error: 'rate_limited' } });
  });

  it('does not count a blocked caller against later limits', async () => {
    const limits = [
      { key: 'caller', max: 1, windowSeconds: 3600 },
      { key: 'total', max: 2, windowSeconds: 3600 },
    ];
    await enforceLimits(limits);
    await enforceLimits(limits);
    await enforceLimits(limits);
    expect(await enforceLimits([{ key: 'total', max: 2, windowSeconds: 3600 }])).toBeNull();
  });

  it('refuses when the counter store fails', async () => {
    failing = true;
    expect(await enforceLimits([{ key: 'a', max: 5, windowSeconds: 60 }])).toMatchObject({ status: 503 });
  });

  it('reads the address the platform appended, not one the caller sent', () => {
    expect(clientIp(request('1.1.1.1, 203.0.113.7:5123'))).toBe('203.0.113.7');
    expect(clientIp(request('[2001:db8::1]:443'))).toBe('2001:db8::1');
    expect(clientIp(request())).toBe('unknown');
  });

  it('falls back when a limit setting is missing or invalid', () => {
    process.env.TEST_LIMIT = 'abc';
    expect(limitFromEnv('TEST_LIMIT', 7)).toBe(7);
    process.env.TEST_LIMIT = '0';
    expect(limitFromEnv('TEST_LIMIT', 7)).toBe(0);
  });
});
