import type { CartDoc } from '../../src/db/carts';
import {
  addItem,
  CartLockedError,
  getCart,
  setQty,
  updateCartPricing,
} from '../../src/db/carts';

jest.mock('@petapp/common', () => ({
  getCosmos: jest.fn(),
}));

const { getCosmos } = jest.requireMock('@petapp/common') as {
  getCosmos: jest.MockedFunction<() => Promise<{ database: { container: () => any } }>>;
};

function createCartContainer(readResult: { resource?: CartDoc } | { error: { code: number } }) {
  const read = 'error' in readResult ? jest.fn().mockRejectedValue(readResult.error) : jest.fn().mockResolvedValue(readResult);
  const item = jest.fn(() => ({ read }));
  const upsert = jest.fn().mockResolvedValue(undefined);
  const items = { upsert };
  const container = { item, items };
  const cosmos = { database: { container: jest.fn(() => container) } };
  getCosmos.mockResolvedValue(cosmos as any);
  return { container, read, upsert, cosmos };
}

describe('db/carts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2024-02-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns an empty cart when no record exists', async () => {
    createCartContainer({ error: { code: 404 } });

    const cart = await getCart('acct-empty');

    expect(cart).toMatchObject({
      id: 'acct-empty',
      accountId: 'acct-empty',
      items: [],
      summary: { subtotal: 0, tax: 0, shipping: 0, discount: 0, total: 0, currency: 'USD' },
      lockedOrderId: null,
    });
  });

  it('adds items, merging duplicates and clearing pricing', async () => {
    const existing: CartDoc = {
      id: 'acct-1',
      accountId: 'acct-1',
      items: [
        {
          id: 'ci_existing',
          productId: 'prod-1',
          variant: 'v1',
          title: 'Old title',
          price: 1000,
          qty: 1,
          assetUrl: 'blob://pet',
          metadata: null,
        },
      ],
      summary: { currency: 'USD', subtotal: 1000, tax: 0, shipping: 0, discount: 0, total: 1000 },
      pricing: { source: 'catalog', expiresAt: '2024-02-01T01:00:00.000Z' },
      paymentIntentId: null,
      updatedAt: 'old',
      lockedOrderId: null,
    };
    const ctx = createCartContainer({ resource: existing });
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.42);

    const result = await addItem('acct-1', {
      productId: 'prod-1',
      variant: 'v1',
      title: 'Updated title',
      price: 2500,
      qty: 2,
      assetUrl: 'blob://pet',
      metadata: { printful: { variantId: 123 } },
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: 'ci_existing',
      qty: 3,
      price: 2500,
      title: 'Updated title',
      metadata: { printful: { variantId: 123 } },
    });
    expect(result.pricing?.expiresAt).toBeNull();
    expect(ctx.upsert).toHaveBeenCalled();

    randomSpy.mockRestore();
  });

  it('prevents modifications when the cart is locked to an order', async () => {
    const locked: CartDoc = {
      id: 'acct-locked',
      accountId: 'acct-locked',
      items: [],
      summary: { currency: 'USD', subtotal: 0, tax: 0, shipping: 0, discount: 0, total: 0 },
      pricing: null,
      paymentIntentId: null,
      updatedAt: 'old',
      lockedOrderId: 'order-1',
    };
    createCartContainer({ resource: locked });

    await expect(
      addItem('acct-locked', { productId: 'p', variant: 'v', title: 'Tee', price: 1000 })
    ).rejects.toThrow(CartLockedError);
  });

  it('updates cart pricing summary and lock fields', async () => {
    const base: CartDoc = {
      id: 'acct-2',
      accountId: 'acct-2',
      items: [],
      summary: { currency: 'USD', subtotal: 0, tax: 0, shipping: 0, discount: 0, total: 0 },
      pricing: null,
      paymentIntentId: null,
      updatedAt: 'old',
      lockedOrderId: null,
    };
    const ctx = createCartContainer({ resource: base });

    const updated = await updateCartPricing(
      'acct-2',
      { source: 'estimate', printfulCost: { total: 1234 } },
      { summary: { shipping: 500, tax: 100 }, lockToOrderId: 'order-2' }
    );

    expect(updated.pricing).toMatchObject({ source: 'estimate', printfulCost: { total: 1234 } });
    expect(updated.summary).toMatchObject({ shipping: 500, tax: 100, currency: 'USD' });
    expect(updated.lockedOrderId).toBe('order-2');
    expect(ctx.upsert).toHaveBeenCalledWith(expect.objectContaining({ lockedOrderId: 'order-2' }), expect.anything());
  });

  it('removes an item when quantity is set to zero', async () => {
    const base: CartDoc = {
      id: 'acct-3',
      accountId: 'acct-3',
      items: [
        { id: 'ci_a', productId: 'p', variant: 'v', title: 'Item', price: 500, qty: 1 },
        { id: 'ci_b', productId: 'p2', variant: 'v2', title: 'Other', price: 250, qty: 2 },
      ],
      summary: { currency: 'USD', subtotal: 1000, tax: 0, shipping: 0, discount: 0, total: 1000 },
      pricing: null,
      paymentIntentId: null,
      updatedAt: 'old',
      lockedOrderId: null,
    };
    const ctx = createCartContainer({ resource: base });

    const updated = await setQty('acct-3', 'ci_a', 0);

    expect(updated.items.map((i) => i.id)).toEqual(['ci_b']);
    expect(ctx.upsert).toHaveBeenCalled();
  });
});
