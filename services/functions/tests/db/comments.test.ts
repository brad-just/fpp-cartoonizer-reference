async function setupCommentsModule(fetchNextResult?: { resources?: any[]; continuationToken?: string | null }) {
  jest.resetModules();
  const fetchNext = jest.fn().mockResolvedValue({
    resources: fetchNextResult?.resources ?? [],
    continuationToken: fetchNextResult?.continuationToken ?? null,
  });
  const hasMoreResults = jest.fn().mockReturnValueOnce(true).mockReturnValue(false);
  const query = jest.fn(() => ({ fetchNext, hasMoreResults }));
  const container = { items: { query } };
  const getContainersMock = jest.fn().mockResolvedValue({ comments: container });

  jest.doMock('@petapp/common', () => ({
    getContainers: getContainersMock,
  }));

  const mod = await import('../../src/db/comments');
  // Clear any cached data from previous tests
  mod.invalidateCommentsCache();
  return { mod, getContainersMock, query, fetchNext, hasMoreResults };
}

describe('db/comments', () => {
  afterEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  it('listCommentsByProduct returns empty when productId is missing', async () => {
    const { mod, query } = await setupCommentsModule();
    const res = await mod.listCommentsByProduct('', 'v1');
    expect(res.items).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('listCommentsByProduct filters by approved status and variant', async () => {
    const { mod, query } = await setupCommentsModule({ resources: [{ id: 'c1' }], continuationToken: 'next' });

    const res = await mod.listCommentsByProduct('prod-1', 'v1', 5, 'token');

    expect(res.items).toHaveLength(1);
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.stringContaining('c.status = @status'),
        parameters: expect.arrayContaining([
          { name: '@productId', value: 'prod-1' },
          { name: '@variantId', value: 'v1' },
          { name: '@status', value: 'approved' },
        ]),
      }),
      expect.objectContaining({
        maxItemCount: 5,
        continuationToken: 'token',
        partitionKey: 'prod-1',
      })
    );
  });

  it('listSpotlightComments fetches and caches on first call', async () => {
    const { mod, query } = await setupCommentsModule({
      resources: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
    });

    const res = await mod.listSpotlightComments(2);

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.stringContaining('c.spotlight = true'),
        parameters: [{ name: '@status', value: 'approved' }],
      }),
      expect.objectContaining({
        enableCrossPartitionQuery: true,
      })
    );
    expect(res.items).toHaveLength(2);
    expect(res.continuationToken).toBe('offset:2');
  });

  it('listSpotlightComments returns from cache on subsequent calls', async () => {
    const { mod, query } = await setupCommentsModule({
      resources: [{ id: 'c1' }, { id: 'c2' }],
    });

    // First call populates cache
    await mod.listSpotlightComments(10);
    expect(query).toHaveBeenCalledTimes(1);

    // Second call should use cache
    const res = await mod.listSpotlightComments(10);
    expect(query).toHaveBeenCalledTimes(1); // Still 1, no new DB call
    expect(res.items).toHaveLength(2);
  });

  it('listSpotlightComments handles offset pagination from cache', async () => {
    const { mod } = await setupCommentsModule({
      resources: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }],
    });

    // First call with limit 2
    const first = await mod.listSpotlightComments(2);
    expect(first.items.map((i: any) => i.id)).toEqual(['c1', 'c2']);
    expect(first.continuationToken).toBe('offset:2');

    // Second call with offset token
    const second = await mod.listSpotlightComments(2, 'offset:2');
    expect(second.items.map((i: any) => i.id)).toEqual(['c3', 'c4']);
    expect(second.continuationToken).toBeNull();
  });

  it('listSpotlightComments falls back to DB for legacy continuation tokens', async () => {
    const { mod, query, fetchNext } = await setupCommentsModule({
      resources: [{ id: 'c1' }],
    });

    // First populate cache
    await mod.listSpotlightComments(10);

    // Reset mock to track new calls
    query.mockClear();
    fetchNext.mockClear();

    // Call with a legacy (non-offset) continuation token
    await mod.listSpotlightComments(10, 'legacy-cosmos-token');

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.stringContaining('c.spotlight = true'),
      }),
      expect.objectContaining({
        continuationToken: 'legacy-cosmos-token',
        enableCrossPartitionQuery: true,
      })
    );
  });

  it('invalidateSpotlightCache clears the spotlight cache', async () => {
    const { mod, query } = await setupCommentsModule({
      resources: [{ id: 'c1' }],
    });

    // Populate cache
    await mod.listSpotlightComments(10);
    expect(query).toHaveBeenCalledTimes(1);

    // Invalidate and call again
    mod.invalidateSpotlightCache();
    await mod.listSpotlightComments(10);
    expect(query).toHaveBeenCalledTimes(2); // New DB call after invalidation
  });
});
