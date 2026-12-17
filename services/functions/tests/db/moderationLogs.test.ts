import type { ModerationLogEntry } from '../../src/db/moderationLogs';

jest.mock('@petapp/common', () => ({
  getContainers: jest.fn(),
}));

jest.mock('uuid', () => ({
  v4: jest.fn(() => 'uuid-generated'),
}));

const { getContainers } = jest.requireMock('@petapp/common') as {
  getContainers: jest.MockedFunction<() => Promise<{ moderationLogs: any }>>;
};

describe('db/moderationLogs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('upserts moderation entries with generated ids and timestamps', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2024-04-01T00:00:00.000Z'));
    const upsert = jest.fn().mockResolvedValue(undefined);
    getContainers.mockResolvedValue({ moderationLogs: { items: { upsert } } });
    let logModeration!: (entry: ModerationLogEntry) => Promise<void>;
    await jest.isolateModulesAsync(async () => {
      ({ logModeration } = await import('../../src/db/moderationLogs'));
    });

    await logModeration({
      accountId: 'acct-1',
      type: 'image',
      model: 'omni',
      flagged: true,
    });

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'uuid-generated',
        accountId: 'acct-1',
        type: 'image',
        model: 'omni',
        flagged: true,
        createdAt: '2024-04-01T00:00:00.000Z',
        updatedAt: '2024-04-01T00:00:00.000Z',
      })
    );
    jest.useRealTimers();
  });

  it('logs a warning when persistence fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const upsert = jest.fn().mockRejectedValue(new Error('boom'));
    getContainers.mockResolvedValue({ moderationLogs: { items: { upsert } } });
    let logModeration!: (entry: ModerationLogEntry) => Promise<void>;
    await jest.isolateModulesAsync(async () => {
      ({ logModeration } = await import('../../src/db/moderationLogs'));
    });

    await logModeration({
      accountId: 'acct-1',
      type: 'prompt',
      model: 'gpt',
      flagged: false,
    });

    expect(warn).toHaveBeenCalledWith(
      '[moderationLogs] failed to log moderation result',
      'boom'
    );
    warn.mockRestore();
  });
});
