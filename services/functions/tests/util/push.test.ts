import { sendExpoPush } from '../../src/util/push';

describe('util/push sendExpoPush', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ data: [{ status: 'ok', id: 'receipt-1' }] }),
    })) as any;
  });

  it('sends push notifications for multiple recipients and parses response', async () => {
    const results = await sendExpoPush({
      to: ['ExponentPushToken1', 'ExponentPushToken2'],
      title: 'Hi',
      body: 'Message',
      data: { type: 'test' },
    });

    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      method: 'POST',
    }));
    expect(results).toEqual([{ status: 'ok', id: 'receipt-1' }]);
  });

  it('throws when Expo returns error', async () => {
    (fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => 'error',
    });
    await expect(sendExpoPush({ to: 'ExponentPushToken1' })).rejects.toThrow('Expo push error (500): error');
  });
});
