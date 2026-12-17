import type { OrderDoc, OrderShipment } from '../../src/db/orders';

jest.mock('@petapp/common', () => ({
  getContainers: jest.fn(),
}));

const { getContainers } = jest.requireMock('@petapp/common') as {
  getContainers: jest.MockedFunction<() => Promise<{ orders: any }>>;
};

const baseOrder: OrderDoc = {
  id: 'order-1',
  accountId: 'acct-1',
  status: 'created',
  currency: 'USD',
  totals: { subtotal: 1000, tax: 0, shipping: 0, discount: 0, total: 1000 },
  shippingAddress: { name: 'N', address1: '1', city: 'C', countryCode: 'US', zip: '12345' },
  lineItems: [{ id: 'line-1', productId: 'prod', variant: 'v1', title: 'Item', qty: 2, unitPrice: 500 }],
  timeline: [],
  metadata: {},
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
};

type OrdersOverrides = Partial<{
  fetchNextResult: { resources?: OrderDoc[]; continuationToken?: string | null };
  readResource: OrderDoc | null;
}>;

async function loadOrdersModule(overrides: OrdersOverrides = {}) {
  const fetchNext = jest.fn().mockResolvedValue(overrides.fetchNextResult ?? { resources: [], continuationToken: null });
  const query = jest.fn(() => ({ fetchNext }));
  const read = jest.fn().mockResolvedValue({ resource: overrides.readResource ?? baseOrder });
  const replace = jest.fn().mockResolvedValue(undefined);
  const item = jest.fn(() => ({ read, replace }));
  const create = jest.fn().mockResolvedValue({ resource: undefined });
  const container = {
    items: {
      create,
      query,
      upsert: jest.fn(),
    },
    item,
  };
  getContainers.mockResolvedValue({ orders: container });
  let mod: typeof import('../../src/db/orders');
  await jest.isolateModulesAsync(async () => {
    mod = await import('../../src/db/orders');
  });
  return { mod: mod!, fetchNext, query, create, read, replace };
}

describe('db/orders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('createOrder applies defaults and stores via Cosmos', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-04-01T12:00:00.000Z'));
    const { mod, create } = await loadOrdersModule();
    const input: OrderDoc = {
      ...baseOrder,
      createdAt: undefined as any,
      updatedAt: undefined as any,
      timeline: [],
      shippingAddress: { ...baseOrder.shippingAddress, saved: undefined },
    };

    const saved = await mod.createOrder(input);

    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      shippingAddress: expect.objectContaining({ saved: false }),
      timeline: [{ at: '2024-04-01T12:00:00.000Z', state: 'created', source: 'system' }],
    }), { disableAutomaticIdGeneration: true });
    expect(saved.createdAt).toBe('2024-04-01T12:00:00.000Z');
    expect(saved.updatedAt).toBe('2024-04-01T12:00:00.000Z');
    jest.useRealTimers();
  });

  it('listOrders forwards pagination options', async () => {
    const sample = { ...baseOrder, id: 'order-99' };
    const { mod, query, fetchNext } = await loadOrdersModule({
      fetchNextResult: { resources: [sample], continuationToken: 'token-123' },
    });

    const result = await mod.listOrders('acct-1', { limit: 5, cursor: 'cur' });

    expect(query).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      partitionKey: 'acct-1',
      maxItemCount: 5,
      continuationToken: 'cur',
    }));
    expect(fetchNext).toHaveBeenCalled();
    expect(result.items).toEqual([sample]);
    expect(result.continuation).toBe('token-123');
  });

  it('decorateOrderForResponse infers delivered dates and return eligibility', async () => {
    const { mod } = await loadOrdersModule();
    jest.useFakeTimers().setSystemTime(new Date('2024-04-05T00:00:00.000Z'));
    const shipments: OrderShipment[] = [
      { id: 1, shippedAt: '2024-03-31T00:00:00.000Z', deliveredAt: '2024-04-01T00:00:00.000Z' },
    ];
    const order: OrderDoc = {
      ...baseOrder,
      shipments,
      returns: [
        {
          id: 'ret-1',
          reason: 'The product is damaged',
          status: 'requested',
          createdAt: '2024-04-02T00:00:00.000Z',
          updatedAt: '2024-04-02T00:00:00.000Z',
          items: [{ lineItemId: 'line-1', quantity: 1 }],
        },
      ],
    };

    const decorated = mod.decorateOrderForResponse(order);

    expect(decorated.deliveredAt).toBe('2024-04-01T00:00:00.000Z');
    expect(decorated.returnEligible).toBe(true);
    expect(decorated.returnWindowClosesAt).toBe('2024-05-01T00:00:00.000Z');
    jest.useRealTimers();
  });

  it('decorateOrderForResponse falls back to shipment window when delivery is unknown', async () => {
    const { mod } = await loadOrdersModule();
    jest.useFakeTimers().setSystemTime(new Date('2024-04-10T00:00:00.000Z'));
    const shipments: OrderShipment[] = [
      { id: 1, shippedAt: '2024-04-01T00:00:00.000Z' },
    ];
    const order: OrderDoc = {
      ...baseOrder,
      shipments,
      returns: [
        {
          id: 'ret-1',
          reason: 'The product is damaged',
          status: 'requested',
          createdAt: '2024-04-02T00:00:00.000Z',
          updatedAt: '2024-04-02T00:00:00.000Z',
          items: [{ lineItemId: 'line-1', quantity: 1 }],
        },
      ],
    };

    const decorated = mod.decorateOrderForResponse(order);

    expect(decorated.deliveredAt).toBeNull();
    expect(decorated.returnEligible).toBe(true);
    expect(decorated.returnWindowClosesAt).toBe('2024-05-06T00:00:00.000Z');
    jest.useRealTimers();
  });

  it('normalizePrintfulShipment coerces fields from raw payload', async () => {
    const { mod } = await loadOrdersModule();
    const raw = {
      id: 99,
      carrier: 'UPS',
      status: 'delivered',
      tracking_number: '1Z',
      shipped_at: 1_710_000_000,
      estimated_delivery: '2024-04-10T00:00:00.000Z',
      items: [{ item_id: 12, quantity: 2 }],
    };

    const shipment = mod.normalizePrintfulShipment(raw);

    expect(shipment).toMatchObject({
      id: 99,
      carrier: 'UPS',
      trackingNumber: '1Z',
      shippedAt: new Date(1_710_000_000 * 1000).toISOString(),
      items: [{ itemId: 12, quantity: 2 }],
    });
  });
});
