import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';

import { requireAccountId } from './util/headers';
import { recordLegalAcceptance, composeLegalDocumentResponse } from './legal/service';
import { resolveGuestIdentity, resolveUserIdentity, extractClientMeta } from './legal/context';
import type { LegalDocumentId } from './legal/types';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-guest-authorization',
};

type AcceptPayload = {
  documents?: Array<{ id?: string; captureScreenId?: string }>;
  source?: string;
};

function normalizeDocumentId(value?: string | null): LegalDocumentId | null {
  if (!value) return null;
  const id = value.trim().toLowerCase();
  if (id === 'terms-of-use' || id === 'terms' || id === 'terms_of_use') {
    return 'terms-of-use';
  }
  if (id === 'content-ip' || id === 'content' || id === 'content_ip') {
    return 'content-ip';
  }
  return value.trim();
}

app.http('legal-accept-post', {
  route: 'legal/accept',
  methods: ['POST', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: cors };
    }

    let payload: AcceptPayload | null = null;
    try {
      payload = (await req.json()) as AcceptPayload;
    } catch {
      payload = null;
    }

    const documentEntries = Array.isArray(payload?.documents) ? payload?.documents : [];
    const requestedDocs = new Set<LegalDocumentId>();
    const captureOverrides: Record<LegalDocumentId, string | undefined> = Object.create(null);
    for (const entry of documentEntries) {
      const docId = normalizeDocumentId(entry?.id);
      if (!docId) continue;
      requestedDocs.add(docId);
      if (typeof entry?.captureScreenId === 'string' && entry.captureScreenId.trim()) {
        captureOverrides[docId] = entry.captureScreenId.trim();
      }
    }

    if (!requestedDocs.size) {
      return {
        status: 400,
        headers: cors,
        jsonBody: { error: 'documents_required' },
      };
    }

    try {
      const accountId = await requireAccountId(req);
      const [guestIdentity, userIdentity] = await Promise.all([
        resolveGuestIdentity(req),
        resolveUserIdentity(req),
      ]);
      const { ip, userAgent } = extractClientMeta(req);
      const source = typeof payload?.source === 'string' ? payload?.source : undefined;

      await recordLegalAcceptance({
        accountId,
        docIds: Array.from(requestedDocs),
        source,
        captureScreenOverrides: captureOverrides,
        userId: userIdentity?.userId,
        sessionId: guestIdentity?.sessionId,
        ip,
        userAgent,
      });

      const documents = await composeLegalDocumentResponse(accountId, guestIdentity?.sessionId);

      return {
        status: 200,
        headers: cors,
        jsonBody: { documents },
      };
    } catch (err: any) {
      ctx.error?.('[legal/accept] failed', err?.message || err);
      const status = err?.name === 'AccountResolutionError' ? 401 : 500;
      return {
        status,
        headers: cors,
        jsonBody: { error: status === 401 ? 'account_required' : 'legal_accept_failed' },
      };
    }
  },
});
