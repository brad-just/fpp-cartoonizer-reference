import { app, InvocationContext } from '@azure/functions';
import { createMockupTask, PrintfulError } from './vendors/printful';
import { getMockupBatch, updateVariant } from '@petapp/common';

const MIN_RATE_INTERVAL_MS = Number(process.env.MOCKUP_RATE_LIMIT_MS || 600);
const MAX_FAILURES = Math.max(1, Number(process.env.MOCKUP_MAX_FAILURES || 3));
const MAX_ATTEMPTS = Math.max(1, Number(process.env.MOCKUP_MAX_RETRIES || MAX_FAILURES));
const globalLimiterKey = '__mockup_rate_state__';

type LimiterState = { nextAvailable: number; tail: Promise<void> };

const limiterState: LimiterState =
  ((globalThis as any)[globalLimiterKey] as LimiterState | undefined) ??
  (() => {
    const state: LimiterState = { nextAvailable: Date.now(), tail: Promise.resolve() };
    (globalThis as any)[globalLimiterKey] = state;
    return state;
  })();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function acquireRateLimiter(minIntervalMs: number): Promise<() => void> {
  const previousTail = limiterState.tail;
  let release!: () => void;
  limiterState.tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previousTail;

  const now = Date.now();
  const wait = limiterState.nextAvailable - now;
  if (wait > 0) {
    await sleep(wait);
  }
  limiterState.nextAvailable = Date.now() + minIntervalMs;
  return release;
}

function extendRateLimiter(waitMs: number) {
  limiterState.nextAvailable = Math.max(limiterState.nextAvailable, Date.now() + waitMs);
}

function retryAfterMsFromError(err: PrintfulError): number | null {
  const asString = err?.message || '';
  const match = /after\s+(\d+)\s*seconds?/i.exec(asString);
  if (match) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return secs * 1000;
    }
  }
  return null;
}

type QueueMessage = {
  batchId: string;
  accountId: string;
  variantKey: string;
  productId: string;
  variantId: string;
  printfulProductId: number;
  printfulVariantId: number;
  designUrl: string;
  designFilename?: string;
  files: Array<Record<string, unknown>>;
  options?: Array<Record<string, unknown>>;
  productTemplateId?: number;
};

const QUEUE_NAME = process.env.MOCKUP_QUEUE_NAME || process.env.PRINTFUL_MOCKUP_QUEUE || 'printful-mockups';

function isQueueMessage(payload: any): payload is QueueMessage {
  const coerceNumber = (value: unknown): number | null => {
    const n = typeof value === 'string' ? Number(value) : value;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  };
  const productId = coerceNumber(payload?.printfulProductId);
  const variantId = coerceNumber(payload?.printfulVariantId);
  return (
    typeof payload === 'object' &&
    payload !== null &&
    typeof payload.batchId === 'string' &&
    typeof payload.accountId === 'string' &&
    typeof payload.variantKey === 'string' &&
    typeof payload.productId === 'string' &&
    typeof payload.variantId === 'string' &&
    productId !== null &&
    variantId !== null &&
    typeof payload.designUrl === 'string'
  );
}

function normalizeQueueMessage(payload: any): QueueMessage | null {
  const coerceNumber = (value: unknown): number | null => {
    const n = typeof value === 'string' ? Number(value) : value;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  };
  if (!isQueueMessage(payload)) return null;
  const productId = coerceNumber(payload.printfulProductId);
  const variantId = coerceNumber(payload.printfulVariantId);
  if (productId === null || variantId === null) return null;
  return {
    ...payload,
    printfulProductId: productId,
    printfulVariantId: variantId,
  };
}

function parseQueueMessage(entry: unknown): QueueMessage | null {
  if (!entry) return null;
  if (isQueueMessage(entry)) return normalizeQueueMessage(entry);
  if (typeof entry === 'string') {
    try {
      const decoded = Buffer.from(entry, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded);
      const normalized = normalizeQueueMessage(parsed);
      if (normalized) return normalized;
    } catch {
      try {
        const parsed = JSON.parse(entry);
        const normalized = normalizeQueueMessage(parsed);
        if (normalized) return normalized;
      } catch {
        return null;
      }
    }
  }
  if (typeof entry === 'object') {
    const normalized = normalizeQueueMessage(entry);
    if (normalized) return normalized;
  }
  return null;
}

function coerceTemplateId(value: unknown): number | undefined {
  const raw = typeof value === 'string' ? Number(value) : value;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

function templateIdFromFiles(files: Array<Record<string, unknown>> | undefined): number | undefined {
  if (!Array.isArray(files)) return undefined;
  for (const file of files) {
    const candidate = coerceTemplateId(
      (file as any)?.productTemplateId ?? (file as any)?.product_template_id
    );
    if (candidate !== undefined) {
      return candidate;
    }
  }
  return undefined;
}

function resolveTemplateId(message: QueueMessage): number | undefined {
  const direct = coerceTemplateId(message.productTemplateId);
  if (direct !== undefined) return direct;
  return templateIdFromFiles(message.files);
}

const nowIso = () => new Date().toISOString();

app.storageQueue('mockups-generate-worker', {
  queueName: QUEUE_NAME,
  connection: 'AzureWebJobsStorage',
  handler: async (raw: unknown, context: InvocationContext) => {
    const message = parseQueueMessage(raw);
    if (!message) {
      context.log('[mockupsWorker] Invalid message, skipping');
      return;
    }

    const batch = await getMockupBatch(message.batchId, message.accountId);
    if (!batch) {
      context.log('[mockupsWorker] Batch not found', message.batchId);
      return;
    }

    const variant = batch.products.find((p) => p.key === message.variantKey);
    if (!variant) {
      context.log('[mockupsWorker] Variant not found', message.variantKey);
      return;
    }

    if (variant.status === 'complete') {
      context.log('[mockupsWorker] Variant already complete', variant.key);
      return;
    }

    const attempts = variant.attempts ?? 0;
    const failureCount = variant.failureCount ?? 0;

    if (failureCount >= MAX_FAILURES) {
      context.log('[mockupsWorker] failure limit reached, skipping', { variant: variant.key, failureCount });
      return;
    }

    if (attempts >= MAX_ATTEMPTS) {
      context.log('[mockupsWorker] attempts exceeded, marking failed', { variant: variant.key, attempts });
      await updateVariant(batch, variant.key, {
        status: 'failed',
        errorCode: 'max_attempts',
        errorMessage: 'Exceeded retry attempts for mockup task',
        failureCount: Math.min(MAX_FAILURES, failureCount + 1),
      });
      return;
    }

    const productTemplateId = resolveTemplateId(message);

    const files = Array.isArray(message.files)
      ? message.files.map((file) => {
          const clone: Record<string, unknown> = { ...file };
          delete (clone as any).product_template_id;
          const fromFile = coerceTemplateId(
            (clone as any)?.productTemplateId ?? (clone as any)?.product_template_id
          );
          const templateId = fromFile ?? productTemplateId;
          if (templateId !== undefined) {
            clone.product_template_id = templateId;
          }
          delete (clone as any).productTemplateId;
          return clone;
        })
      : undefined;

    const payload: Record<string, unknown> = {
      variant_ids: [message.printfulVariantId],
      files,
      options: message.options,
      format: 'png',
    };
    let release: (() => void) | null = null;
    for (let attempt = attempts; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        release = await acquireRateLimiter(MIN_RATE_INTERVAL_MS);
        const result = await createMockupTask(message.printfulProductId, payload);
        const taskKey = result?.task_key;
        context.log('[mockupsWorker] Task created', { taskKey, variant: message.variantKey, attempt });

        await updateVariant(batch, message.variantKey, {
          status: 'submitted',
          taskKey,
          attempts: attempt + 1,
          submittedAt: nowIso(),
          errorCode: undefined,
          errorMessage: undefined,
        });
        return;
      } catch (err: any) {
        context.error?.('[mockupsWorker] Printful error', err?.message || err);
        if (err instanceof PrintfulError) {
          const code = err.code || err.status || 500;
          if (code === 429 || code >= 500) {
            const backoffMs = retryAfterMsFromError(err) ?? Math.min(60000, MIN_RATE_INTERVAL_MS * Math.pow(2, attempt));
            extendRateLimiter(backoffMs);
            context.log('[mockupsWorker] Backing off', { variant: variant.key, waitMs: backoffMs, attempt: attempt + 1 });
            await updateVariant(batch, message.variantKey, {
              status: variant.status ?? 'rendering',
              attempts: attempt + 1,
              errorCode: String(code),
              errorMessage: err.message,
            }).catch(() => {});
            if (release) {
              release();
              release = null;
            }
            await sleep(backoffMs);
            continue;
          }
          await updateVariant(batch, message.variantKey, {
            status: 'failed',
            errorCode: String(code),
            errorMessage: err.message,
            attempts: attempt + 1,
            failureCount: Math.min(MAX_FAILURES, failureCount + 1),
          });
          return;
        }

        await updateVariant(batch, message.variantKey, {
          status: 'failed',
          errorCode: 'unknown',
          errorMessage: err?.message || 'Unknown error',
          attempts: attempt + 1,
          failureCount: Math.min(MAX_FAILURES, failureCount + 1),
        });
        return;
      } finally {
        if (release) {
          release();
          release = null;
        }
      }
    }

    await updateVariant(batch, message.variantKey, {
      status: 'failed',
      errorCode: 'max_attempts',
      errorMessage: 'Exceeded retry attempts for mockup task',
      failureCount: Math.min(MAX_FAILURES, failureCount + 1),
    });
  },
});
