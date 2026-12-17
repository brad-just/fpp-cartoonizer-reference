import type { JobDoc } from '../../src/types';

jest.mock('@petapp/common', () => ({
  getContainers: jest.fn(),
}));

const { getContainers } = jest.requireMock('@petapp/common') as {
  getContainers: jest.MockedFunction<() => Promise<{ jobs: any }>>;
};

const jobDoc: JobDoc = {
  id: 'job-1',
  accountId: 'acct-1',
  petId: 'pet-1',
  sourceBlobName: 'blob',
  status: 'queued',
  createdAt: 'now',
  updatedAt: 'now',
};

describe('db/jobs helpers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('putJob logs etag values after upsert', async () => {
    const upsert = jest.fn().mockResolvedValue({ headers: { etag: '"etag123"' } });
    getContainers.mockResolvedValue({ jobs: { items: { upsert } } });
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { putJob } = await import('../../src/db/jobs');

    await putJob(jobDoc);

    expect(upsert).toHaveBeenCalledWith(jobDoc);
    expect(logSpy).toHaveBeenCalledWith('[jobs.put]', { id: 'job-1', pk: 'acct-1', etag: '"etag123"' });
    logSpy.mockRestore();
  });

  it('getJob returns results from partition read and skips fallbacks', async () => {
    const primaryRead = jest.fn().mockResolvedValue({ resource: jobDoc });
    const secondaryRead = jest.fn();
    const item = jest.fn((_id: string, pk: string) => ({
      read: pk === 'acct-1' ? primaryRead : secondaryRead,
    }));
    getContainers.mockResolvedValue({ jobs: { item } });
    const { getJob } = await import('../../src/db/jobs');

    const job = await getJob('job-1', 'acct-1');

    expect(job).toEqual(jobDoc);
    expect(primaryRead).toHaveBeenCalled();
    expect(secondaryRead).not.toHaveBeenCalled();
  });

  it('getJob returns null when partition read fails (no insecure fallback)', async () => {
    const failRead = jest.fn().mockRejectedValue({ code: 404 });
    const item = jest.fn(() => ({ read: failRead }));
    getContainers.mockResolvedValue({ jobs: { item } });
    const { getJob } = await import('../../src/db/jobs');

    const job = await getJob('job-1', 'acct-1');

    expect(job).toBeNull();
  });

  it('getJob returns null when accountId does not match job accountId', async () => {
    const wrongAccountJob = { ...jobDoc, accountId: 'different-account' };
    const primaryRead = jest.fn().mockResolvedValue({ resource: wrongAccountJob });
    const item = jest.fn(() => ({ read: primaryRead }));
    getContainers.mockResolvedValue({ jobs: { item } });
    const { getJob } = await import('../../src/db/jobs');

    const job = await getJob('job-1', 'acct-1');

    expect(job).toBeNull();
  });

  it('getJobForAccounts returns job when one of the accountIds matches', async () => {
    const failRead = jest.fn().mockRejectedValue({ code: 404 });
    const successRead = jest.fn().mockResolvedValue({ resource: jobDoc });
    const item = jest.fn((_id: string, pk: string) => ({
      read: pk === 'acct-1' ? successRead : failRead,
    }));
    getContainers.mockResolvedValue({ jobs: { item } });
    const { getJobForAccounts } = await import('../../src/db/jobs');

    const job = await getJobForAccounts('job-1', ['acct-other', 'acct-1']);

    expect(job).toEqual(jobDoc);
  });

  it('getJobForAccounts returns null when no accountIds match', async () => {
    const failRead = jest.fn().mockRejectedValue({ code: 404 });
    const item = jest.fn(() => ({ read: failRead }));
    getContainers.mockResolvedValue({ jobs: { item } });
    const { getJobForAccounts } = await import('../../src/db/jobs');

    const job = await getJobForAccounts('job-1', ['acct-other', 'acct-wrong']);

    expect(job).toBeNull();
  });

  it('getJobForAccounts returns null for empty accountIds array', async () => {
    const { getJobForAccounts } = await import('../../src/db/jobs');

    const job = await getJobForAccounts('job-1', []);

    expect(job).toBeNull();
  });

  it('updateJob proxies to upsert', async () => {
    const upsert = jest.fn();
    getContainers.mockResolvedValue({ jobs: { items: { upsert } } });
    const { updateJob } = await import('../../src/db/jobs');

    await updateJob(jobDoc);

    expect(upsert).toHaveBeenCalledWith(jobDoc);
  });
});
