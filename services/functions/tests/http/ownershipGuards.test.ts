jest.mock('@azure/functions', () => ({ app: { http: jest.fn() } }));
jest.mock('@petapp/common', () => ({ makeReadUrl: jest.fn(), accountOwnsAssetBlob: jest.fn(async () => false) }));
jest.mock('../../src/http/withAuth', () => ({ requireIdentity: (handler: any) => handler }));
jest.mock('../../src/util/headers', () => ({ requireAccountId: jest.fn(async () => 'me') }));
jest.mock('../../src/db/carts', () => ({
  getCart: jest.fn(async () => ({ items: [{ price: 100, qty: 1 }], summary: { total: 100 } })),
  setCartPaymentIntent: jest.fn(),
}));
jest.mock('../../src/db/orders', () => ({ getOrder: jest.fn(async () => ({ id: 'order-1' })), initiateReturn: jest.fn() }));
jest.mock('../../src/db/settings', () => ({ getBusinessSettings: jest.fn(async () => ({ returnAddress: {} })) }));
jest.mock('../../src/util/shippo', () => ({ createReturnLabel: jest.fn() }));

const mockPaymentIntents = { retrieve: jest.fn(), update: jest.fn(), create: jest.fn() };
jest.mock('stripe', () => jest.fn(() => ({ paymentIntents: mockPaymentIntents })));

const load = (module: string) => {
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  const { app } = jest.requireMock('@azure/functions');
  require(module);
  return app.http.mock.calls[app.http.mock.calls.length - 1][1].handler;
};

const request = (body: unknown) =>
  ({ params: { orderId: 'order-1' }, headers: new Map(), json: async () => body }) as any;
const context = { error: jest.fn(), log: jest.fn() } as any;

describe('ownership guards', () => {
  it('will not update another account payment intent', async () => {
    mockPaymentIntents.retrieve.mockResolvedValue({ metadata: { accountId: 'them' } });
    const handler = load('../../src/checkoutPaymentIntent');
    const res = await handler(request({ paymentIntentId: 'pi_theirs' }), context, {});
    expect(res).toMatchObject({ status: 403 });
    expect(mockPaymentIntents.update).not.toHaveBeenCalled();
  });

  it('will not sign another account return attachment', async () => {
    const handler = load('../../src/ordersReturn');
    const res = await handler(request({ reason: 'damaged', attachments: [{ blobName: 'them/photo.jpg' }] }), context, {});
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(jest.requireMock('@petapp/common').makeReadUrl).not.toHaveBeenCalled();
    expect(jest.requireMock('../../src/db/orders').initiateReturn).not.toHaveBeenCalled();
  });
});
