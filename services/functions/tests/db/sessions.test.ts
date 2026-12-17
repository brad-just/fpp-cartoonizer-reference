import type { SessionDoc } from '../../src/db/sessions';

jest.mock('@petapp/common', () => ({
  getContainers: jest.fn(),
}));

jest.mock('../../src/auth/guestTokens', () => ({
  hashRefreshToken: jest.fn((token: string) => `hash(${token})`),
}));

const { getContainers } = jest.requireMock('@petapp/common') as {
  getContainers: jest.MockedFunction<() => Promise<{ sessions: any }>>;
};

function setupSessionsContainer() {
  const store: Record<string, SessionDoc> = {};
  const create = jest.fn(async (doc: SessionDoc) => {
    store[doc.id] = doc;
    return { resource: doc };
  });
  const read = jest.fn(async (sessionId: string, accountId: string) => {
    const resource = Object.values(store).find((s) => s.id === sessionId && s.accountId === accountId) ?? null;
    if (!resource) throw { code: 404 };
    return { resource };
  });
  const patch = jest.fn().mockResolvedValue(undefined);
  const item = jest.fn((id: string, accountId: string) => ({
    read: () => read(id, accountId),
    patch,
  }));
  const query = jest.fn(() => ({
    getAsyncIterator: jest.fn(() => ({
      async *[Symbol.asyncIterator]() {
        yield { resources: Object.values(store) };
      },
    })),
  }));
  const container = { items: { create, query }, item } as any;
  getContainers.mockResolvedValue({ sessions: container });
  return { create, read, patch, item, query, store };
}

describe('db/sessions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2024-04-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('createGuestSession hashes and stores refresh token data', async () => {
    const { create } = setupSessionsContainer();
    let mod!: typeof import('../../src/db/sessions');
    await jest.isolateModulesAsync(async () => {
      mod = await import('../../src/db/sessions');
    });

    const session = await mod.createGuestSession({
      accountId: 'acct-1',
      familyId: 'fam-1',
      refreshToken: 'secret',
      refreshVersion: 'v1',
      slidingExpiry: new Date('2024-04-01T01:00:00.000Z'),
      absoluteExpiry: new Date('2024-04-10T00:00:00.000Z'),
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'acct-1',
        refreshTokenHash: 'hash(secret)',
        expiresAt: '2024-04-01T01:00:00.000Z',
        absoluteExpiresAt: '2024-04-10T00:00:00.000Z',
      })
    );
    expect(session.status).toBe('active');
  });

  it('rotateSessionRefreshToken patches stored session hash', async () => {
    const { patch, store } = setupSessionsContainer();
    const existing: SessionDoc = {
      id: 'sess-1',
      accountId: 'acct-1',
      familyId: 'fam-1',
      type: 'guest',
      status: 'active',
      refreshTokenHash: 'hash(old)',
      refreshVersion: 'v0',
      createdAt: '2024-04-01T00:00:00.000Z',
      updatedAt: '2024-04-01T00:00:00.000Z',
      lastUsedAt: '2024-04-01T00:00:00.000Z',
      expiresAt: '2024-04-01T02:00:00.000Z',
      absoluteExpiresAt: '2024-05-01T00:00:00.000Z',
    };
    store[existing.id] = existing;
    let mod!: typeof import('../../src/db/sessions');
    await jest.isolateModulesAsync(async () => {
      mod = await import('../../src/db/sessions');
    });

    const updated = await mod.rotateSessionRefreshToken({
      accountId: 'acct-1',
      sessionId: 'sess-1',
      refreshToken: 'new-secret',
      refreshVersion: 'v2',
      slidingExpiry: new Date('2024-04-01T03:00:00.000Z'),
    });

    expect(patch).toHaveBeenCalledWith({
      operations: expect.arrayContaining([
        expect.objectContaining({ path: '/refreshTokenHash', value: 'hash(new-secret)' }),
        expect.objectContaining({ path: '/previousRefreshTokenHash', value: 'hash(old)' }),
      ]),
    });
    expect(updated?.refreshVersion).toBe('v2');
  });
});
