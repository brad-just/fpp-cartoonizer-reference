import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { createShareLink } from './db/shareLinks';
import { getJobForAccounts } from './db/jobs';
import { AccountResolutionError, requireAccountIds } from './util/headers';

type ShareCreatePayload = {
  jobId?: string;
};

export async function handler(req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> {
  try {
    const accountIds = await requireAccountIds(req);
    const body = (await req.json().catch(() => ({}))) as ShareCreatePayload;
    const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
    if (!jobId) {
      return { status: 400, jsonBody: { error: 'jobId required' } };
    }

    const job = await getJobForAccounts(jobId, accountIds);
    if (!job) {
      return { status: 404, jsonBody: { error: 'job_not_found' } };
    }
    if (job.status !== 'done' || !job.resultBlobName) {
      return { status: 409, jsonBody: { error: 'job_not_ready' } };
    }

    const link = await createShareLink({ accountId: job.accountId, jobId });
    ctx.log('[sharePost] created', { id: link.id, accountId: job.accountId, jobId });
    return { status: 201, jsonBody: { shareId: link.id } };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    ctx.error('[sharePost] error', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }
}

app.http('share-post', {
  route: 'share',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler,
});
