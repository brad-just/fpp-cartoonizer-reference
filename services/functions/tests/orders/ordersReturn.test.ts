import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

jest.mock('@petapp/common', () => ({}));

jest.mock('../../src/http/withAuth', () => ({
  requireIdentity: (handler: any) => handler,
}));

jest.mock('../../src/util/headers', () => ({
  requireAccountId: jest.fn(async () => 'acct'),
}));

jest.mock('../../src/util/http', () => ({
  getRouteParam: jest.fn(() => 'order-1'),
}));

jest.mock('../../src/db/orders', () => ({
  getOrder: jest.fn(async () => ({ shippingAddress: { address1: '1', city: 'c', stateCode: 'CA', zip: '12345', countryCode: 'US' } })),
  initiateReturn: jest.fn(async () => ({ order: {}, entry: {} })),
}));

jest.mock('../../src/db/settings', () => ({
  getBusinessSettings: jest.fn(async () => ({ returnAddress: { name: 'Biz', street1: '1', city: 'c', state: 'CA', zip: '12345', country: 'US' } })),
}));

jest.mock('../../src/util/shippo', () => ({
  createReturnLabel: jest.fn(async () => ({ carrier: 'carrier', trackingNumber: 'track', labelUrl: 'url', shippoObjectId: 'id' })),
}));

jest.mock('@petapp/common', () => ({
  makeReadUrl: jest.fn(async () => 'https://storage/returns/blob'),
}));

const loadHandler = async () => {
  jest.resetModules();
  mockApp.http.mockClear();
  await import('../../src/ordersReturn');
  const calls = mockApp.http.mock.calls;
  const callArgs = calls[calls.length - 1] || [];
  const handler = (Array.isArray(callArgs) ? callArgs[1]?.handler : callArgs?.handler) as
    | ((req: HttpRequest, ctx: InvocationContext, identity: any) => Promise<any>)
    | undefined;
  return handler as (req: HttpRequest, ctx: InvocationContext, identity: any) => Promise<any>;
};

const createRequest = (body: any): HttpRequest =>
  ({
    headers: new Map(),
    json: jest.fn().mockResolvedValue(body),
  } as unknown as HttpRequest);

const createContext = () =>
  ({
    error: jest.fn(),
  } as unknown as InvocationContext);

let handler: (req: HttpRequest, ctx: InvocationContext, identity: any) => Promise<any>;

describe('ordersReturn handler', () => {
  beforeAll(async () => {
    handler = await loadHandler();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires order id', async () => {
    const { getRouteParam } = jest.requireMock('../../src/util/http');
    getRouteParam.mockReturnValueOnce(undefined);
    const res = await handler(createRequest({ reason: 'damaged' }), createContext(), {} as any);
    expect(res).toMatchObject({ status: 400, jsonBody: { error: 'order_id_required' } });
  });

  it('requires reason field', async () => {
    const res = await handler(createRequest({}), createContext(), {} as any);
    expect(res).toMatchObject({ status: 400, jsonBody: { error: 'reason_required' } });
  });

  it('requires return address configuration', async () => {
    const settingsMock = jest.requireMock('../../src/db/settings').getBusinessSettings;
    settingsMock.mockResolvedValueOnce({});
    const res = await handler(createRequest({ reason: 'damaged' }), createContext(), {} as any);
    expect(res).toMatchObject({ status: 500, jsonBody: { error: 'return_address_missing' } });
  });
});
