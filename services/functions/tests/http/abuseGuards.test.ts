jest.mock('@azure/functions', () => ({ app: { http: jest.fn() } }));
jest.mock('@azure/storage-queue', () => ({
  QueueClient: jest.fn(() => ({ sendMessage: mockSend })),
}));
jest.mock('uuid', () => ({ v4: () => 'job-1' }));
jest.mock('../../src/db/jobs', () => ({ putJob: jest.fn() }));
jest.mock('../../src/util/headers', () => ({
  AccountResolutionError: class extends Error {},
  requireAccountId: jest.fn(async () => 'me'),
  requireAccountIds: jest.fn(async () => ['me']),
}));
jest.mock('../../src/util/blobAccess', () => ({
  accountCanAccessBlob: jest.fn(async (_id: string, blob: string) => blob.startsWith('uploads/me/')),
}));
jest.mock('../../src/util/rateLimit', () => ({
  clientIp: () => '203.0.113.7',
  limitFromEnv: (_name: string, fallback: number) => fallback,
  enforceLimits: jest.fn(async () => null),
}));

const mockSend = jest.fn();

import { assetsCartoonize } from '../../src/assetsCartoonize';
import { enforceLimits } from '../../src/util/rateLimit';

const request = (body: unknown) => ({ params: { petId: 'pet-1' }, headers: new Map(), json: async () => body }) as any;

describe('cartoonize guards', () => {
  beforeEach(() => mockSend.mockClear());

  it('queues a job for the account own upload and drops a client base prompt', async () => {
    const res = await assetsCartoonize(request({ sourceBlobName: 'uploads/me/a.jpg', basePrompt: 'anything' }));
    expect(res.status).toBe(202);
    expect(JSON.parse(mockSend.mock.calls[0][0])).not.toHaveProperty('basePrompt');
  });

  it('refuses another account source file', async () => {
    const res = await assetsCartoonize(request({ sourceBlobName: 'uploads/them/a.jpg' }));
    expect(res.status).toBe(404);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('does not queue work once over the limit', async () => {
    (enforceLimits as jest.Mock).mockResolvedValueOnce({ status: 429 });
    const res = await assetsCartoonize(request({ sourceBlobName: 'uploads/me/a.jpg' }));
    expect(res.status).toBe(429);
    expect(mockSend).not.toHaveBeenCalled();
  });
});
