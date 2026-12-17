import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { listLegalDocuments } from './db/legalDocuments';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
  'Cache-Control': 'public, max-age=300',
};

app.http('legal-documents-get', {
  route: 'legal/documents',
  methods: ['GET', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: CORS };
    }

    try {
      const docs = await listLegalDocuments();
      const documents = docs.map((doc) => ({
        id: doc.id || doc.title || 'legal',
        title: doc.title || 'Legal',
        version: doc.version || 'v1',
        updatedAt: doc.updatedAt,
        descriptionBlocks: Array.isArray(doc.descriptionBlocks) ? doc.descriptionBlocks : [],
        previewBullets: Array.isArray(doc.previewBullets)
          ? doc.previewBullets.map((item) => String(item)).filter(Boolean)
          : undefined,
      }));

      return {
        status: 200,
        headers: CORS,
        jsonBody: { documents },
      };
    } catch (err: any) {
      ctx.error?.('[legal/documents] failed', err?.message || err);
      return {
        status: 500,
        headers: CORS,
        jsonBody: { error: 'legal_documents_failed' },
      };
    }
  },
});
