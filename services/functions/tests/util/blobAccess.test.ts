jest.mock('@petapp/common', () => ({
  accountOwnsAssetBlob: jest.fn(async (accountId: string, blob: string) => accountId === 'me' && blob === 'pet-1/job.png'),
}));

import { accountCanAccessBlob } from '../../src/util/blobAccess';

describe('accountCanAccessBlob', () => {
  it('allows the account prefix and saved assets', async () => {
    expect(await accountCanAccessBlob('me', 'uploads/me/a.jpg')).toBe(true);
    expect(await accountCanAccessBlob('me', 'me/batch/a.png')).toBe(true);
    expect(await accountCanAccessBlob('me', 'pet-1/job.png')).toBe(true);
  });

  it('refuses other accounts and dot segments', async () => {
    expect(await accountCanAccessBlob('me', 'uploads/them/a.jpg')).toBe(false);
    expect(await accountCanAccessBlob('them', 'pet-1/job.png')).toBe(false);
    expect(await accountCanAccessBlob('me', 'uploads/me/../them/a.jpg')).toBe(false);
  });
});
