import { app, InvocationContext } from '@azure/functions';
import { getJob, updateJob } from './db/jobs';

export async function logPoison(queueEntry: unknown, context: InvocationContext) {
  const q = typeof queueEntry === 'string' ? queueEntry
        : Buffer.isBuffer(queueEntry) ? queueEntry.toString('utf8')
        : JSON.stringify(queueEntry);
  context.error('[poison] message:', q);
  try {
    const parsed = JSON.parse(q);
    const accountId = parsed?.accountId as string | undefined;
    if (parsed?.jobId && accountId) {
      const job = await getJob(parsed.jobId, accountId);
      if (job) {
        job.status = 'failed';
        (job as any).err = 'poisoned message';
        job.updatedAt = new Date().toISOString();
        await updateJob(job);
      }
    }
  } catch {}
}

app.storageQueue('cartoonize-poison-logger', {
  queueName: (process.env.CARTOONIZE_QUEUE || 'cartoonize') + '-poison',
  connection: 'STORAGE_CONN',
  handler: logPoison,
});
