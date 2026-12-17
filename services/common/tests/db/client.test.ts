const containerMap: Record<string, { name: string; read: jest.Mock }> = {};

const databaseMock = {
  container: jest.fn((name: string) => {
    if (!containerMap[name]) {
      containerMap[name] = {
        name,
        read: jest.fn().mockResolvedValue({ resource: { partitionKey: { paths: [`/${name}`] } } }),
      };
    }
    return containerMap[name];
  }),
};

const cosmosClientInstance = {
  database: jest.fn(() => databaseMock),
};

const CosmosClientMock = jest.fn(() => cosmosClientInstance);

jest.mock('@azure/cosmos', () => ({
  CosmosClient: CosmosClientMock,
}));

const ORIGINAL_ENV = { ...process.env };

describe('db/client getContainers', () => {
  beforeEach(() => {
    jest.resetModules();
    Object.keys(containerMap).forEach((key) => delete containerMap[key]);
    databaseMock.container.mockClear();
    cosmosClientInstance.database.mockClear();
    CosmosClientMock.mockClear();
    process.env = {
      ...ORIGINAL_ENV,
      COSMOS_URL: 'https://cosmos.local',
      COSMOS_KEY: 'test-key',
      COSMOS_DB: 'petapp-test',
      COSMOS_MOCKUPS_CONTAINER: 'customMockups',
    };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    jest.clearAllMocks();
  });

  it('creates containers once and logs diagnostics only for the first call', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { getContainers } = await import('../../src/db/client');

    const first = await getContainers();
    const second = await getContainers();

    expect(CosmosClientMock).toHaveBeenCalledWith({ endpoint: 'https://cosmos.local', key: 'test-key' });
    expect(cosmosClientInstance.database).toHaveBeenCalledWith('petapp-test');
    expect(databaseMock.container).toHaveBeenCalledWith('jobs');
    expect(databaseMock.container).toHaveBeenCalledWith('customMockups');
    expect(first.mockupBatches).toBe(second.mockupBatches);
    expect(containerMap.jobs.read).toHaveBeenCalledTimes(1);
    expect(containerMap.customMockups.read).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy.mock.calls[0][0]).toBe('[cosmos] db:');

    logSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
