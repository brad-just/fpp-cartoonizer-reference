import type { PrintfulOrderInput } from '../../src/vendors/printful';

const baseInput: PrintfulOrderInput = {
  recipient: {
    name: 'Tester',
    address1: '123 Street',
    city: 'City',
    state_code: 'CA',
    country_code: 'US',
    zip: '12345',
  },
  items: [
    {
      variant_id: 401,
      quantity: 1,
      files: [{ url: 'https://cdn/item.png' }],
    },
  ],
};

const mockJsonResponse = (result: any, status = 200, code = 200, error?: any) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => 'application/json' },
  text: async () => JSON.stringify({ code, result, error }),
});

const setMockFetch = () => {
  const mock = jest.fn();
  (globalThis as any).fetch = mock;
  return mock;
};

const getFetchMock = () => (globalThis.fetch as jest.Mock);

describe('vendors/printful', () => {
  beforeEach(() => {
    jest.resetModules();
    setMockFetch();
  });

  it('estimates order costs via POST and parses response', async () => {
    getFetchMock().mockResolvedValue(
      mockJsonResponse({ costs: { currency: 'USD', subtotal: 500, total: 500 } })
    );

    let estimateOrderCosts!: typeof import('../../src/vendors/printful').estimateOrderCosts;
    await jest.isolateModulesAsync(async () => {
      ({ estimateOrderCosts } = await import('../../src/vendors/printful'));
    });

    const costs = await estimateOrderCosts(baseInput);

    const [url, init] = getFetchMock().mock.calls[0];
    expect(String(url)).toContain('/orders/estimate-costs');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string).items[0].variant_id).toBe(401);
    expect(costs).toEqual({ currency: 'USD', subtotal: 500, total: 500 });
  });

  it('updates orders with confirm flag and encodes identifiers', async () => {
    getFetchMock().mockResolvedValue(mockJsonResponse({ id: 1, status: 'created' }));
    let updateOrder!: typeof import('../../src/vendors/printful').updateOrder;
    await jest.isolateModulesAsync(async () => {
      ({ updateOrder } = await import('../../src/vendors/printful'));
    });

    await updateOrder('ext id', { metadata: { note: 'hello' } }, { confirm: true });

    const [url, init] = getFetchMock().mock.calls[0];
    expect(String(url)).toContain('/orders/ext%20id?confirm=1');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string).metadata.note).toBe('hello');
  });

  it('throws PrintfulError when API responds with failure', async () => {
    getFetchMock().mockResolvedValue(mockJsonResponse(null, 404, 404, { message: 'missing' }));

    let getOrder!: typeof import('../../src/vendors/printful').getOrder;
    let PrintfulError!: typeof import('../../src/vendors/printful').PrintfulError;
    await jest.isolateModulesAsync(async () => {
      ({ getOrder, PrintfulError } = await import('../../src/vendors/printful'));
    });

    await expect(getOrder('missing')).rejects.toBeInstanceOf(PrintfulError);
  });

  it('creates mockup tasks via POST payload', async () => {
    getFetchMock().mockResolvedValue(mockJsonResponse({ task_key: 'task123' }));

    let createMockupTask!: typeof import('../../src/vendors/printful').createMockupTask;
    await jest.isolateModulesAsync(async () => {
      ({ createMockupTask } = await import('../../src/vendors/printful'));
    });

    const result = await createMockupTask(123, { files: [{ url: 'https://cdn/mockup.png' }] });

    const [url, init] = getFetchMock().mock.calls[0];
    expect(String(url)).toContain('/mockup-generator/create-task/123');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string).files[0].url).toBe('https://cdn/mockup.png');
    expect(result).toEqual({ task_key: 'task123' });
  });
});
