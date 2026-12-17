import type { HttpRequest, InvocationContext } from '@azure/functions';

const mockApp = { http: jest.fn() };
jest.mock('@azure/functions', () => ({ app: mockApp }));

jest.mock('@petapp/common', () => ({}));

jest.mock('../../src/http/withAuth', () => ({
  requireIdentity: (handler: any) => handler,
}));

const mockStripeInstance = {
  paymentIntents: {
    retrieve: jest.fn(),
    capture: jest.fn(),
    cancel: jest.fn(),
  },
  refunds: {
    create: jest.fn(),
  },
};
jest.mock('stripe', () => jest.fn(() => mockStripeInstance));

jest.mock('../../src/util/headers', () => ({
  requireAccountId: jest.fn(async () => 'acct'),
}));

jest.mock('../../src/db/carts', () => ({
  getCart: jest.fn(async () => ({ items: [], summary: { total: 0 }, id: 'cart', accountId: 'acct', updatedAt: new Date().toISOString() })),
  clearCart: jest.fn(async () => {}),
}));

jest.mock('../../src/db/orders', () => ({
  getOrder: jest.fn(async () => null),
  replaceOrder: jest.fn(),
  createOrder: jest.fn(async (order) => order),
  decorateOrderForResponse: jest.fn((order) => order),
  normalizePrintfulShipment: jest.fn((shipment) => shipment),
}));

jest.mock('../../src/vendors/printful', () => ({
  createOrder: jest.fn(),
  confirmOrder: jest.fn(),
  cancelOrder: jest.fn(),
}));

jest.mock('../../src/ordersShared', () => {
  const actual = jest.requireActual('../../src/ordersShared');
  return {
    ...actual,
    buildPrintfulItems: jest.fn(async () => [
      {
        variant_id: 1,
        quantity: 1,
        name: 'Mock Item',
        retail_price: '10.00',
        files: [],
        options: [],
        external_id: 'ext',
      },
    ]),
  };
});

const getMockModules = () => ({
  carts: jest.requireMock('../../src/db/carts') as jest.Mocked<typeof import('../../src/db/carts')>,
  orders: jest.requireMock('../../src/db/orders') as jest.Mocked<typeof import('../../src/db/orders')>,
  printful: jest.requireMock('../../src/vendors/printful') as jest.Mocked<typeof import('../../src/vendors/printful')>,
  shared: jest.requireMock('../../src/ordersShared') as jest.Mocked<typeof import('../../src/ordersShared')>,
});

const loadHandler = async (stripeKey?: string) => {
  jest.resetModules();
  if (stripeKey === undefined) {
    delete process.env.STRIPE_SECRET_KEY;
  } else {
    process.env.STRIPE_SECRET_KEY = stripeKey;
  }
  mockApp.http.mockClear();
  await import('../../src/ordersCreate');
  const calls = mockApp.http.mock.calls;
  const callArgs = calls[calls.length - 1];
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

const baseCart = () => ({
  id: 'cart_acct',
  accountId: 'acct',
  updatedAt: new Date().toISOString(),
  items: [
    {
      id: 'ci_1',
      productId: 'prod_1',
      variant: 'var_1',
      title: 'Mock Item',
      price: 2000,
      qty: 1,
      assetUrl: 'https://example.com/asset.png',
      metadata: {},
    },
  ],
  summary: {
    currency: 'USD',
    subtotal: 2000,
    tax: 0,
    shipping: 0,
    discount: 0,
    total: 2000,
  },
  lockedOrderId: null,
  paymentIntentId: null,
});

const shippingPayload = {
  name: 'Tester',
  address1: '123 Main St',
  city: 'Springfield',
  stateCode: 'CA',
  countryCode: 'US',
  zip: '90210',
};

const resetMockState = () => {
  jest.clearAllMocks();
  mockStripeInstance.paymentIntents.retrieve.mockReset();
  mockStripeInstance.paymentIntents.capture.mockReset();
  mockStripeInstance.paymentIntents.cancel.mockReset();
  mockStripeInstance.refunds.create.mockReset();
};

async function setupHandler(stripeKey = 'sk_test') {
  resetMockState();
  const handler = await loadHandler(stripeKey);
  const { carts, orders, printful, shared } = getMockModules();
  carts.getCart.mockResolvedValue(baseCart());
  carts.clearCart.mockResolvedValue(undefined as any);
  orders.createOrder.mockImplementation(async (order: any) => order);
  orders.replaceOrder.mockReset();
  shared.buildPrintfulItems.mockResolvedValue([
    { variant_id: 1, quantity: 1, name: 'Mock Item', retail_price: '10.00', files: [], options: [], external_id: 'ext' } as any,
  ]);
  printful.createOrder.mockResolvedValue({
    id: 555,
    external_id: 'order-ext',
    status: 'draft',
    costs: { currency: 'USD', subtotal: 0, shipping: 0, tax: 0, discount: 0, total: 0 },
    shipments: [],
  } as any);
  printful.confirmOrder.mockResolvedValue({
    id: 555,
    external_id: 'order-ext',
    status: 'submitted',
    costs: { currency: 'USD', subtotal: 0, shipping: 0, tax: 0, discount: 0, total: 0 },
    shipments: [],
  } as any);
  printful.cancelOrder.mockResolvedValue(undefined as any);
  return { handler, carts, orders, printful, shared };
}

describe('ordersCreate handler', () => {
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('returns 500 when Stripe is not configured', async () => {
    resetMockState();
    const handler = await loadHandler(undefined);
    const res = await handler(createRequest({ paymentIntentId: 'pi' }), createContext(), {} as any);
    expect(res).toMatchObject({ status: 500, jsonBody: { error: 'stripe_not_configured' } });
  });

  const draft = () => ({
    id: 'order-1',
    accountId: 'acct',
    status: 'payment_pending',
    paymentIntentId: null,
    totals: { total: 2600 },
    timeline: [],
  });

  const paymentIntent = (overrides: Record<string, unknown> = {}) => ({
    id: 'pi_1',
    status: 'requires_capture',
    amount: 2600,
    currency: 'usd',
    metadata: { accountId: 'acct' },
    ...overrides,
  });

  async function setupDraft(cartOverrides: Record<string, unknown> = {}, order: any = draft()) {
    const mocks = await setupHandler();
    mocks.carts.getCart.mockResolvedValue({ ...baseCart(), lockedOrderId: 'order-1', ...cartOverrides } as any);
    mocks.orders.getOrder.mockResolvedValue(order);
    mocks.orders.replaceOrder.mockImplementation(async (doc: any) => doc);
    mockStripeInstance.paymentIntents.retrieve.mockResolvedValue(paymentIntent());
    return mocks;
  }

  const submit = (handler: any, body: Record<string, unknown> = { paymentIntentId: 'pi_1', orderId: 'order-1' }) =>
    handler(createRequest(body), createContext(), {} as any);

  const expectNoCharge = () => expect(mockStripeInstance.paymentIntents.capture).not.toHaveBeenCalled();

  it('requires a payment intent and a draft order', async () => {
    const { handler } = await setupDraft();
    expect(await submit(handler, {})).toMatchObject({ status: 400, jsonBody: { error: 'payment_intent_required' } });
    expect(await submit(handler, { paymentIntentId: 'pi_1', shipping: shippingPayload })).toMatchObject({
      status: 400,
      jsonBody: { error: 'order_id_required' },
    });
    expectNoCharge();
  });

  it('captures payment for a pending draft', async () => {
    const { handler } = await setupDraft();
    expect(await submit(handler)).toMatchObject({ status: 201, jsonBody: { status: 'paid' } });
    expect(mockStripeInstance.paymentIntents.capture).toHaveBeenCalledWith('pi_1', { amount_to_capture: 2600 });
  });

  it('does not let the client confirm the Printful order', async () => {
    const { handler, printful } = await setupDraft({}, { ...draft(), printful: { id: 555 } });
    await submit(handler, { paymentIntentId: 'pi_1', orderId: 'order-1', confirmOverride: true });
    expect(printful.confirmOrder).not.toHaveBeenCalled();
  });

  it('rejects payment intents that belong to a different account', async () => {
    const { handler } = await setupDraft();
    mockStripeInstance.paymentIntents.retrieve.mockResolvedValue(
      paymentIntent({ metadata: { accountId: 'another-account' } })
    );
    expect(await submit(handler)).toMatchObject({ status: 403, jsonBody: { error: 'payment_intent_not_authorized' } });
    expectNoCharge();
  });

  it('rejects when cart has a different payment intent locked in', async () => {
    const { handler } = await setupDraft({ paymentIntentId: 'pi_existing' });
    expect(await submit(handler)).toMatchObject({
      status: 409,
      jsonBody: { error: 'payment_intent_mismatch', expected: 'pi_existing', actual: 'pi_1' },
    });
    expectNoCharge();
  });

  it('rejects a draft the cart is no longer locked to', async () => {
    const { handler } = await setupDraft({ lockedOrderId: null });
    expect(await submit(handler)).toMatchObject({ status: 409, jsonBody: { error: 'cart_locked' } });
    expectNoCharge();
  });

  it('accepts a draft that a Printful update moved to created', async () => {
    const { handler } = await setupDraft({}, { ...draft(), status: 'created' });
    expect(await submit(handler)).toMatchObject({ status: 201 });
  });

  it('rejects a cancelled draft', async () => {
    const { handler } = await setupDraft({}, { ...draft(), status: 'canceled' });
    expect(await submit(handler)).toMatchObject({ status: 409, jsonBody: { error: 'order_not_payable' } });
    expectNoCharge();
  });

  it('rejects a payment smaller than the draft total', async () => {
    const { handler } = await setupDraft();
    mockStripeInstance.paymentIntents.retrieve.mockResolvedValue(paymentIntent({ amount: 2000 }));
    expect(await submit(handler)).toMatchObject({ status: 400, jsonBody: { error: 'payment_amount_mismatch' } });
    expectNoCharge();
  });
});
