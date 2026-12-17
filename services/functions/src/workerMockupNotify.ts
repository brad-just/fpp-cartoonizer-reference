import { app, InvocationContext } from '@azure/functions';
import { getMockupBatch, upsertMockupBatch } from '@petapp/common';
import { sendExpoPush } from './util/push';

type NotificationMessage = {
  batchId: string;
  accountId: string;
};

const QUEUE_NAME = process.env.MOCKUP_NOTIFY_QUEUE || 'mockup-ready-notifications';

function parseMessage(entry: unknown): NotificationMessage | null {
  if (!entry) return null;
  if (typeof entry === 'object' && entry !== null) {
    const maybe = entry as any;
    if (typeof maybe.batchId === 'string' && typeof maybe.accountId === 'string') {
      return { batchId: maybe.batchId, accountId: maybe.accountId };
    }
  }
  if (typeof entry === 'string') {
    try {
      const decoded = Buffer.from(entry, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded);
      return parseMessage(parsed);
    } catch {
      try {
        const parsed = JSON.parse(entry);
        return parseMessage(parsed);
      } catch {
        return null;
      }
    }
  }
  return null;
}

const nowIso = () => new Date().toISOString();

app.storageQueue('mockups-notify-worker', {
  queueName: QUEUE_NAME,
  connection: 'AzureWebJobsStorage',
  handler: async (raw: unknown, ctx: InvocationContext) => {
    const message = parseMessage(raw);
    if (!message) {
      ctx.log('[mockupsNotify] invalid message');
      return;
    }

    const batch = await getMockupBatch(message.batchId, message.accountId);
    if (!batch) {
      ctx.log('[mockupsNotify] batch not found', message.batchId);
      return;
    }
    if (!batch.pushToken) {
      ctx.log('[mockupsNotify] no push token for batch', batch.id);
      return;
    }

    try {
      const results = await sendExpoPush({
        to: batch.pushToken,
        sound: 'default',
        title: 'Your merch mockups are ready',
        body: 'Open the store to see your custom products.',
        data: { type: 'mockup-ready', batchId: batch.id },
        priority: 'high',
      });
      ctx.log('[mockupsNotify] push sent', results);
    } catch (err: any) {
      ctx.error?.('[mockupsNotify] push failed', err?.message || err);
    }

    const history = Array.isArray(batch.notificationHistory) ? [...batch.notificationHistory] : [];
    history.push({ channel: 'push', at: nowIso() });
    await upsertMockupBatch({ ...batch, notificationHistory: history });
  },
});
