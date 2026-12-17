import type { AccountDoc } from '../../src/db/accounts';

const fixedNow = new Date('2024-01-01T12:00:00.000Z');

function createContainer() {
  const readMock = jest.fn();
  const replaceMock = jest.fn().mockResolvedValue(undefined);
  const createMock = jest.fn().mockResolvedValue(undefined);
  const itemMock = jest.fn(() => ({
    read: readMock,
    replace: replaceMock,
  }));
  const container = {
    item: itemMock,
    items: {
      create: createMock,
    },
  };
  return { container, readMock, replaceMock, createMock };
}

async function loadModule(container: ReturnType<typeof createContainer>['container']) {
  jest.resetModules();
  jest.useFakeTimers();
  jest.setSystemTime(fixedNow);
  jest.doMock('@petapp/common', () => ({
    getContainers: jest.fn().mockResolvedValue({ accounts: container }),
  }));
  return import('../../src/db/accounts');
}

describe('db/accounts', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.resetModules();
    jest.clearAllMocks();
  });

  it('reads account mapping for a user id', async () => {
    const { container, readMock } = createContainer();
    const doc: AccountDoc = {
      id: 'user-1',
      userId: 'user-1',
      accountIds: ['acct-1'],
      defaultAccountId: 'acct-1',
      createdAt: 'old',
      updatedAt: 'old',
    };
    readMock.mockResolvedValue({ resource: doc });
    const { listAccountsForUser } = await loadModule(container);

    const result = await listAccountsForUser('user-1');

    expect(result).toEqual(doc);
    expect(container.item).toHaveBeenCalledWith('user-1', 'user-1');
  });

  it('returns null when no mapping exists', async () => {
    const { container, readMock } = createContainer();
    readMock.mockRejectedValue({ code: 404 });
    const { listAccountsForUser } = await loadModule(container);

    await expect(listAccountsForUser('missing')).resolves.toBeNull();
  });

  it('creates mapping when first attaching an account', async () => {
    const ctx = createContainer();
    ctx.readMock.mockRejectedValue({ code: 404 });
    const { attachAccountToUser } = await loadModule(ctx.container);

    const result = await attachAccountToUser('user-2', 'acct-99');

    expect(ctx.createMock).toHaveBeenCalledWith({
      id: 'user-2',
      userId: 'user-2',
      accountIds: ['acct-99'],
      defaultAccountId: 'acct-99',
      createdAt: fixedNow.toISOString(),
      updatedAt: fixedNow.toISOString(),
    });
    expect(result.accountIds).toEqual(['acct-99']);
  });

  it('appends accounts when mapping already exists', async () => {
    const ctx = createContainer();
    const existing: AccountDoc = {
      id: 'user-3',
      userId: 'user-3',
      accountIds: ['acct-1'],
      createdAt: 'old',
      updatedAt: 'old',
      defaultAccountId: 'acct-1',
    };
    ctx.readMock.mockResolvedValue({ resource: { ...existing } });
    const { attachAccountToUser } = await loadModule(ctx.container);

    const result = await attachAccountToUser('user-3', 'acct-2');

    expect(result.accountIds).toEqual(['acct-1', 'acct-2']);
    expect(ctx.replaceMock).toHaveBeenCalledWith({
      ...existing,
      accountIds: ['acct-1', 'acct-2'],
      updatedAt: fixedNow.toISOString(),
      defaultAccountId: 'acct-1',
    });
  });
});
