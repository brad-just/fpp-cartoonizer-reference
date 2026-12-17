import { checkReturnEligibility } from '../../src/util/returnEligibility';

const order = (overrides: Record<string, unknown> = {}) =>
  ({
    paymentIntentId: 'pi_1',
    status: 'shipped',
    deliveredAt: new Date().toISOString(),
    lineItems: [{ id: 'li_1', qty: 2 }],
    returns: [],
    ...overrides,
  }) as any;

const request = (overrides: Record<string, unknown> = {}) => ({
  reason: 'I no longer want the product',
  items: [{ lineItemId: 'li_1', quantity: 2 }],
  ...overrides,
});

describe('checkReturnEligibility', () => {
  it('accepts a delivered, paid order', () => {
    expect(checkReturnEligibility(order(), request())).toEqual([{ lineItemId: 'li_1', quantity: 2, note: undefined }]);
  });

  it.each([
    ['an unpaid draft', order({ paymentIntentId: null, status: 'payment_pending' }), request(), 'return_order_not_paid'],
    ['an undelivered order', order({ deliveredAt: null }), request(), 'return_not_delivered'],
    ['an old delivery', order({ deliveredAt: '2000-01-01T00:00:00Z' }), request(), 'return_window_expired'],
    ['an unknown reason', order(), request({ reason: 'x' }), 'invalid_return_reason'],
    [
      'an already returned item',
      order({ returns: [{ status: 'label_created', items: [{ lineItemId: 'li_1', quantity: 2 }] }] }),
      request(),
      'return_quantity_exceeded:li_1',
    ],
  ])('refuses %s', (_label, doc, payload, code) => {
    expect(() => checkReturnEligibility(doc, payload)).toThrow(code);
  });
});
