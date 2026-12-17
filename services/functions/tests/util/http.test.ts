import type { HttpRequest, InvocationContext } from '@azure/functions';
import { requireHeader, getRouteParam, readJson } from '../../src/util/http';

const buildReq = (headers: Record<string, string> = {}, params?: Record<string, string>): HttpRequest => {
  const headerStore = new Map<string, string>();
  for (const [key, value] of Object.entries(headers)) {
    headerStore.set(key.toLowerCase(), value);
  }
  return {
    headers: {
      get: (name: string) => headerStore.get(name.toLowerCase()) || null,
    } as any,
    params,
    json: jest.fn().mockResolvedValue({ ok: true }),
    method: 'GET',
    url: 'https://example.com',
  } as unknown as HttpRequest;
};

const buildCtx = (bindingData?: Record<string, string>): InvocationContext =>
  ({ bindingData } as unknown as InvocationContext);

describe('util/http helpers', () => {
  it('requireHeader is case-insensitive', () => {
    const req = buildReq({ Authorization: 'Bearer token' });
    expect(requireHeader(req, 'authorization')).toBe('Bearer token');
    expect(() => requireHeader(buildReq(), 'x-test')).toThrow('Missing header: x-test');
  });

  it('getRouteParam reads from request params and binding data', () => {
    expect(getRouteParam(buildReq({}, { id: '123' }), buildCtx(), 'id')).toBe('123');
    expect(getRouteParam(buildReq(), buildCtx({ name: 'abc' }), 'name')).toBe('abc');
    expect(getRouteParam(buildReq(), buildCtx(), 'missing')).toBe('');
  });

  it('readJson defers to request.json()', async () => {
    const req = buildReq();
    const payload = await readJson(req);
    expect(payload).toEqual({ ok: true });
    expect(req.json).toHaveBeenCalled();
  });
});
