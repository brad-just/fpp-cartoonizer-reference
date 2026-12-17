import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { QueueClient } from '@azure/storage-queue';
import { v4 as uuid } from 'uuid';
import { putJob } from './db/jobs';
import type { JobDoc } from './types';
import { AccountResolutionError, requireAccountId, requireAccountIds } from './util/headers';
import { accountCanAccessBlob } from './util/blobAccess';
import { clientIp, enforceLimits, limitFromEnv } from './util/rateLimit';

const DAY = 24 * 60 * 60;

function sanitizeAcceptanceMarker(value: any): LegalAcceptanceMarker | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const documentId = typeof value.documentId === 'string' ? value.documentId : undefined;
  const version = typeof value.version === 'string' ? value.version : undefined;
  if (!documentId || !version) return undefined;
  const marker: LegalAcceptanceMarker = { documentId: documentId as any, version };
  if (typeof value.acceptedAt === 'string') marker.acceptedAt = value.acceptedAt;
  if (value.scope === 'account' || value.scope === 'session') marker.scope = value.scope;
  return marker;
}
import type { LegalAcceptanceMarker } from './legal/types';

export async function assetsCartoonize(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const accountId = await requireAccountId(req);

    const petId = (req.params as Record<string, string>)['petId'];
    if (!petId) return { status: 400, jsonBody: { error: 'petId path param required' } };
    // petId becomes part of the result's blob path.
    if (/[\\/]|^\.{1,2}$/.test(petId)) return { status: 400, jsonBody: { error: 'invalid_pet_id' } };

    const body = (await req.json()) as {
      sourceBlobName?: string;
      style?: string;
      petName?: string;
      userPrompt?: string;
      species?: string;
      contentIpAcceptance?: LegalAcceptanceMarker;
    };
    const { sourceBlobName, style, petName, userPrompt, species, contentIpAcceptance } = body;
    if (!sourceBlobName) return { status: 400, jsonBody: { error: 'sourceBlobName required' } };
    const normalizedAcceptance = sanitizeAcceptanceMarker(contentIpAcceptance);

    // A signed-in user can hold several accounts; the source may belong to any of them.
    const owners = await requireAccountIds(req);
    const allowed = await Promise.all(owners.map((id) => accountCanAccessBlob(id, sourceBlobName)));
    if (!allowed.some(Boolean)) return { status: 404, jsonBody: { error: 'source_not_found' } };

    const refused = await enforceLimits([
      { key: `cartoon:account:${accountId}`, max: limitFromEnv('LIMIT_CARTOONS_PER_ACCOUNT_DAY', 20), windowSeconds: DAY },
      { key: `cartoon:ip:${clientIp(req)}`, max: limitFromEnv('LIMIT_CARTOONS_PER_IP_DAY', 40), windowSeconds: DAY },
      { key: 'cartoon:total', max: limitFromEnv('LIMIT_CARTOONS_TOTAL_DAY', 500), windowSeconds: DAY },
    ]);
    if (refused) return refused;

    const timestamp = new Date().toISOString();
    const job: JobDoc = {
      id: uuid(),
      accountId,
      petId,
      sourceBlobName,
      style,
      species,
      status: 'queued',
      createdAt: timestamp,
      updatedAt: timestamp,
      contentIpAcceptance: normalizedAcceptance,
    };
    await putJob(job);

    const queueName = process.env.CARTOONIZE_QUEUE || 'cartoonize';
    const queue = new QueueClient(process.env.STORAGE_CONN!, queueName);
    const payload = {
      jobId: job.id,
      accountId,
      petId,
      sourceBlobName,
      style,
      petName,
      userPrompt,
      species,
      contentIpAcceptance: normalizedAcceptance,
    };
    await queue.sendMessage(JSON.stringify(payload));

    console.log('[assetsCartoonize] queued', { jobId: job.id, queue: queueName });
    return { status: 202, jsonBody: { jobId: job.id, status: job.status } };
  } catch (err: any) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    throw err;
  }
}

app.http('assets-cartoonize', {
  route: 'pets/{petId}/assets/cartoonize',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: assetsCartoonize,
});
