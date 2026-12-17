import { applyPrintfulSnapshot } from '../../src/util/printfulSync';
import type { OrderDoc } from '../../src/db/orders';

const makeOrder = (): OrderDoc => ({
  id: 'order-1',
  accountId: 'acct-1',
  status: 'created',
  currency: 'USD',
  totals: { subtotal: 1000, tax: 0, shipping: 0, discount: 0, total: 1000 },
  shippingAddress: { name: 'Tester', address1: '123 St', city: 'City', countryCode: 'US', zip: '12345' },
  lineItems: [],
  timeline: [],
  createdAt: 'now',
  updatedAt: 'now',
});

describe('util/printfulSync applyPrintfulSnapshot', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2024-04-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('updates order status, shipments, and timeline from snapshot', () => {
    const order = makeOrder();
    const snapshot = {
      id: 123,
      status: 'fulfilled',
      shipments: [{ id: 1, tracking_number: 'TRACK1' } as any],
      costs: { total: 10.5, currency: 'USD', subtotal: 10.5, shipping: 0, tax: 0, discount: 0 },
    };

    const result = applyPrintfulSnapshot(order, snapshot, { appendTimeline: true });

    expect(result.statusChanged).toBe(true);
    expect(order.status).toBe('shipped');
    expect(order.shipments?.[0]?.trackingNumber).toBe('TRACK1');
    expect(order.timeline?.slice(-1)[0]).toMatchObject({
      note: 'Printful status: fulfilled',
      state: 'shipped',
    });
    expect(order.printful?.costs?.total).toBe(1050);
    expect(order.printfulSyncedAt).toBe('2024-04-01T00:00:00.000Z');
  });
});
