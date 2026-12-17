const mockHttp = jest.fn();
const mockStripe = {
  paymentIntents: { retrieve: jest.fn(), cancel: jest.fn() },
  refunds: { create: jest.fn() },
  webhooks: { constructEvent: jest.fn() },
};
const mockOrders = {
  getOrder: jest.fn(),
  replaceOrder: jest.fn(async (order: any) => order),
  decorateOrderForResponse: (order: any) => order,
  findOrderByPaymentIntent: jest.fn(),
  updateOrderStatus: jest.fn(),
};

jest.mock('@azure/functions', () => ({ app: { http: mockHttp } }));
jest.mock('stripe', () => jest.fn(() => mockStripe));
jest.mock('../../src/db/orders', () => mockOrders);
jest.mock('../../src/db/carts', () => ({
  getCart: jest.fn(async () => ({ lockedOrderId: null })),
  updateCartPricing: jest.fn(),
  addItem: jest.fn(async () => ({ items: [] })),
  CartLockedError: class extends Error {},
}));
jest.mock('../../src/http/withAuth', () => ({ requireIdentity: (handler: any) => handler }));
jest.mock('../../src/util/headers', () => ({
  requireAccountId: jest.fn(async () => 'acct'),
  AccountResolutionError: class extends Error {},
}));
jest.mock('../../src/util/http', () => ({ getRouteParam: () => 'order-1' }));
jest.mock('../../src/vendors/printful', () => ({ cancelOrder: jest.fn() }));
jest.mock('@petapp/common', () => ({
  findProductVariant: jest.fn(async () => ({
    product: { id: 'p', name: 'Mug' },
    variant: { id: 'v', label: 'S', price: 1000 },
  })),
}));

process.env.STRIPE_SECRET_KEY = 'sk_test_x';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x';

const context = { log: jest.fn(), error: jest.fn(), warn: jest.fn() } as any;
const handlerFor = async (module: string) => {
  mockHttp.mockClear();
  jest.resetModules();
  await import(module);
  return mockHttp.mock.calls[0][1].handler;
};
const request = (body: unknown) =>
  ({
    headers: new Map([['stripe-signature', 'sig']]),
    json: async () => body,
    text: async () => '{}',
    arrayBuffer: async () => new ArrayBuffer(0),
  }) as any;

beforeEach(() => jest.clearAllMocks());

it('refunds the captured charge when a paid order is canceled', async () => {
  const handler = await handlerFor('../../src/ordersCancel');
  mockOrders.getOrder.mockResolvedValue({ id: 'order-1', status: 'paid', paymentIntentId: 'pi_1', timeline: [] });
  mockStripe.paymentIntents.retrieve.mockResolvedValue({
    status: 'succeeded',
    latest_charge: { amount_captured: 2600, amount_refunded: 0 },
  });
  mockStripe.refunds.create.mockResolvedValue({ id: 're_1', amount: 2600, status: 'succeeded', currency: 'usd' });

  await handler(request({}), context, {});

  expect(mockStripe.paymentIntents.retrieve).toHaveBeenCalledWith('pi_1', { expand: ['latest_charge'] });
  expect(mockStripe.refunds.create).toHaveBeenCalledWith(
    { payment_intent: 'pi_1', amount: 2600 },
    { idempotencyKey: 'refund_order-1' }
  );
});

it('retries a failed refund when a canceled order is canceled again', async () => {
  const handler = await handlerFor('../../src/ordersCancel');
  mockOrders.getOrder.mockResolvedValue({
    id: 'order-1',
    status: 'canceled',
    paymentIntentId: 'pi_1',
    timeline: [{ source: 'user', state: 'canceled' }],
  });
  mockStripe.paymentIntents.retrieve.mockResolvedValue({
    status: 'succeeded',
    latest_charge: { amount_captured: 2600, amount_refunded: 0 },
  });
  mockStripe.refunds.create.mockResolvedValue({ id: 're_1', amount: 2600, status: 'succeeded', currency: 'usd' });

  await handler(request({}), context, {});

  expect(mockStripe.refunds.create).toHaveBeenCalledTimes(1);
});

it.each([
  [false, 0],
  [true, 1],
])('marks an order canceled only on a full refund (refunded=%s)', async (refunded, calls) => {
  const handler = await handlerFor('../../src/webhooksStripe');
  mockStripe.webhooks.constructEvent.mockReturnValue({
    type: 'charge.refunded',
    data: { object: { payment_intent: 'pi_1', refunded } },
  });
  mockOrders.findOrderByPaymentIntent.mockResolvedValue({ id: 'order-1', accountId: 'acct' });

  await handler(request({}), context);

  expect(mockOrders.updateOrderStatus).toHaveBeenCalledTimes(calls);
});

it.each([1.5, 0, -2, '3'])('refuses a cart quantity of %p', async (qty) => {
  const handler = await handlerFor('../../src/cartItemsPost');
  const res = await handler(request({ productId: 'p', variant: 'v', qty }), context);
  expect(res.status).toBe(400);
});
