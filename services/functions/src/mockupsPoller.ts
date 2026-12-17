import { app, InvocationContext } from '@azure/functions';
import { listBatchesNeedingPoll, updateVariant } from '@petapp/common';
import { completeVariantFromUrls } from '@petapp/common';
import { getMockupTask } from './vendors/printful';

const PENDING_VARIANT_STATUSES = new Set(['rendering', 'submitted']);
const POLL_SCHEDULE = process.env.MOCKUP_POLL_SCHEDULE || '0 */2 * * * *';
const ENABLE_POLLING = (process.env.ENABLE_MOCKUP_POLLING ?? 'true').toLowerCase() !== 'false';
const RATE_DELAY_MS = Number(process.env.MOCKUP_POLL_RATE_MS || 800);
const MAX_FAILURES = Math.max(1, Number(process.env.MOCKUP_MAX_FAILURES || 3));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizeStatus(status?: string) {
  return (status || '').toLowerCase();
}

function extractUrls(result: Awaited<ReturnType<typeof getMockupTask>>, variantId?: number): string[] {
  const urls: string[] = [];

  for (const mockup of result?.mockups ?? []) {
    if (
      typeof variantId === 'number' &&
      variantId > 0 &&
      Array.isArray(mockup?.variant_ids) &&
      mockup.variant_ids.length &&
      !mockup.variant_ids.includes(variantId)
    ) {
      continue;
    }
    if (typeof (mockup as any)?.mockup_url === 'string') {
      const trimmed = (mockup as any).mockup_url.trim();
      if (trimmed) urls.push(trimmed);
    }
    if (Array.isArray(mockup?.extra)) {
      for (const extra of mockup.extra) {
        if (typeof extra?.url === 'string' && extra.url.trim()) {
          urls.push(extra.url.trim());
        }
      }
    }
  }

  for (const printfile of result?.printfiles ?? []) {
    if (
      typeof variantId === 'number' &&
      variantId > 0 &&
      Array.isArray(printfile?.variant_ids) &&
      printfile.variant_ids.length &&
      !printfile.variant_ids.includes(variantId)
    ) {
      continue;
    }
    if (typeof printfile?.url === 'string' && printfile.url.trim()) {
      urls.push(printfile.url.trim());
    }
  }

  return urls;
}

app.timer('mockups-poller', {
  schedule: POLL_SCHEDULE,
  handler: async (_timer, context: InvocationContext) => {
    if (!ENABLE_POLLING) {
      context.log('[mockupsPoller] polling disabled via ENABLE_MOCKUP_POLLING');
      return;
    }

    const batches = await listBatchesNeedingPoll(25);
    if (!batches.length) {
      context.log('[mockupsPoller] no batches require polling');
      return;
    }

    context.log('[mockupsPoller] polling batches', { count: batches.length });

    for (let batch of batches) {
      const variants = batch.products ?? [];
      for (const variant of variants) {
        if (!PENDING_VARIANT_STATUSES.has(variant.status)) continue;
        if (!variant.taskKey) continue;
        try {
          await sleep(RATE_DELAY_MS);
          const result = await getMockupTask(variant.taskKey);
          const status = normalizeStatus(result?.status);

          if (!status || status === 'pending' || status === 'processing') {
            continue;
          }

          if (status.includes('fail') || status.includes('error') || status.includes('cancel')) {
            const currentFailures = variant.failureCount ?? 0;
            await updateVariant(batch, variant.key, {
              status: 'failed',
              errorCode: 'printful_failed',
              errorMessage: result?.status || 'Printful mockup failed',
              failureCount: Math.min(MAX_FAILURES, currentFailures + 1),
            });
            continue;
          }

          const urls = extractUrls(result, variant.printfulVariantId);
          if (!urls.length) {
            context.log('[mockupsPoller] no files in Printful response', { batchId: batch.id, variant: variant.key });
            continue;
          }

          const updated = await completeVariantFromUrls({ batch, variantKey: variant.key, urls });
          // updated is null if variant was not found (batch replaced) - keep using original batch
          if (updated) {
            batch = updated;
          }
        } catch (err: any) {
          context.error('[mockupsPoller] error polling task', {
            batchId: batch.id,
            variant: variant.key,
            message: err?.message || err,
          });
        }
      }
    }
  },
});
