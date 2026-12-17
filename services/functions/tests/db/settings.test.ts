jest.mock('@petapp/common', () => ({
  getContainers: jest.fn(),
}));

const { getContainers } = jest.requireMock('@petapp/common') as {
  getContainers: jest.MockedFunction<() => Promise<{ settings: any }>>;
};

describe('db/settings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2024-04-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('caches business settings with TTL', async () => {
    const read = jest.fn()
      .mockResolvedValueOnce({ resource: { id: 'business', returnAddress: { name: 'Biz' } } })
      .mockResolvedValue({ resource: { id: 'business', returnAddress: { name: 'Biz 2' } } });
    const settings = { item: jest.fn(() => ({ read })) };
    getContainers.mockResolvedValue({ settings });

    let mod!: typeof import('../../src/db/settings');
    await jest.isolateModulesAsync(async () => {
      mod = await import('../../src/db/settings');
    });

    const first = await mod.getBusinessSettings();
    const second = await mod.getBusinessSettings();

    expect(first?.returnAddress?.name).toBe('Biz');
    expect(second?.returnAddress?.name).toBe('Biz');
    expect(read).toHaveBeenCalledTimes(1);

    jest.setSystemTime(Date.now() + 61_000);
    const third = await mod.getBusinessSettings();
    expect(third?.returnAddress?.name).toBe('Biz 2');
  });
});
