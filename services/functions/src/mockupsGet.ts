import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { requireAccountId, AccountResolutionError } from './util/headers';
import { getMockupBatch } from '@petapp/common';
import { toMockupBatchView } from './mockupsShared';

export async function getMockupBatchHandler(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);
    const batchId = (req.params as any)?.batchId ?? '';
    if (!batchId) {
      return { status: 400, jsonBody: { error: 'batchId required' } };
    }

    const doc = await getMockupBatch(batchId, accountId);
    if (!doc) {
      return { status: 404, jsonBody: { error: 'not_found' } };
    }

    const view = await toMockupBatchView(doc);
    return {
      status: 200,
      jsonBody: {
        batch: view,
        pollAfterSeconds: Number(process.env.MOCKUP_POLL_AFTER_SECONDS || 10),
      },
      headers: { 'cache-control': 'no-store' },
    };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    console.error('[mockupsGet] Error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error', message: err?.message || 'Unhandled error' } };
  }
}

app.http('mockups-get', {
  route: 'mockups/{batchId}',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: getMockupBatchHandler,
});
