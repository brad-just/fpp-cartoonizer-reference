import type { OrderDoc } from '../../src/db/orders';

const shippoInstance = {
  trackingStatus: {
    create: jest.fn(),
    get: jest.fn(),
  },
  shipments: {
    create: jest.fn(),
  },
  transactions: {
    create: jest.fn(),
  },
};

jest.mock('shippo', () => ({
  Shippo: jest.fn(() => shippoInstance),
}));

const { Shippo } = jest.requireMock('shippo') as { Shippo: jest.Mock };

let parseTrackingResponse: typeof import('../../src/util/shippo').parseTrackingResponse;
let createReturnLabel: typeof import('../../src/util/shippo').createReturnLabel;
let ensureShippoTracking: typeof import('../../src/util/shippo').ensureShippoTracking;

beforeEach(async () => {
  jest.resetModules();
  Shippo.mockClear();
  shippoInstance.trackingStatus.create.mockReset();
  shippoInstance.trackingStatus.get.mockReset();
  shippoInstance.shipments.create.mockReset();
  shippoInstance.transactions.create.mockReset();
  process.env.SHIPPO_API_KEY = 'test-key';
  ({ parseTrackingResponse, createReturnLabel, ensureShippoTracking } = await import('../../src/util/shippo'));
});

describe('util/shippo parseTrackingResponse', () => {
  it('normalizes tracking payload', () => {
    const { shippoData, estimatedDelivery } = parseTrackingResponse({
      object_id: 'obj-1',
      tracking_number: 'TRACK',
      trackingStatus: {
        status: 'DELIVERED',
        statusDate: '2024-04-01T00:00:00Z',
        substatus: { code: 'arrived' },
        eta: '2024-04-02T00:00:00Z',
        location: { city: 'City', state: 'CA', zip: '12345', country: 'US' },
      },
    });
    expect(shippoData.status).toBe('DELIVERED');
    expect(shippoData.location?.city).toBe('City');
    expect(estimatedDelivery).toBe(shippoData.eta);
  });
});

describe('util/shippo createReturnLabel', () => {
  it('creates shipment and transaction, returning label data', async () => {
    shippoInstance.shipments.create.mockResolvedValue({ rates: [{ objectId: 'rate-1' }] });
    shippoInstance.transactions.create.mockResolvedValue({
      status: 'SUCCESS',
      labelUrl: 'https://label',
      trackingNumber: 'TRACK',
      objectId: 'obj-1',
      rate: { provider: 'UPS' },
    });

    const result = await createReturnLabel({
      orderId: 'order-1',
      accountId: 'acct-1',
      returnId: 'ret-1',
      addressFrom: { street1: '1', city: 'c', state: 'CA', zip: '12345', country: 'US' },
      addressTo: { street1: '2', city: 'c', state: 'CA', zip: '54321', country: 'US' },
      parcel: { length: 10, width: 10, height: 2, weight: 1 },
    });

    expect(result).toMatchObject({
      labelUrl: 'https://label',
      trackingNumber: 'TRACK',
      carrier: 'UPS',
      shippoObjectId: 'obj-1',
    });
  });
});

describe('util/shippo ensureShippoTracking', () => {
  it('registers tracking and updates shipments', async () => {
    const order: OrderDoc = {
      id: 'order-1',
      accountId: 'acct-1',
      status: 'shipped',
      currency: 'USD',
      totals: { subtotal: 0, tax: 0, shipping: 0, discount: 0, total: 0 },
      shippingAddress: { name: 'Test', address1: '1', city: 'c', countryCode: 'US', zip: '12345' },
      lineItems: [],
      shipments: [{ carrier: 'UPS', trackingNumber: '123', shippo: undefined }],
      timeline: [],
      createdAt: 'now',
      updatedAt: 'now',
    };
    shippoInstance.trackingStatus.create.mockResolvedValue({
      trackingStatus: { status: 'DELIVERED', statusDate: '2024-04-01T00:00:00Z' },
    });

    const updated = await ensureShippoTracking(order);

    expect(updated).toBe(true);
    expect(order.shipments?.[0]?.shippo?.status).toBe('DELIVERED');
    expect(order.timeline?.length).toBeGreaterThan(0);
  });
});
