import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { upsertEmailToList } from './db/emailList';
import { AccountResolutionError, requireAccountId } from './util/headers';

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

app.http('emailListPost', {
  route: 'email-list',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const accountId = await requireAccountId(req);

      const body = (await req.json().catch(() => ({}))) as any;
      const email = (body?.email || '').toString().trim();
      if (!email || !isValidEmail(email)) {
        return { status: 400, jsonBody: { error: 'A valid email is required.' } };
      }
      const source =
        typeof body?.source === 'string' && body.source.trim() ? body.source.trim() : undefined;

      await upsertEmailToList(email, source, accountId);

      return { status: 200, jsonBody: { ok: true } };
    } catch (err: any) {
      if (err instanceof AccountResolutionError) {
        return { status: 401, jsonBody: { error: 'unauthorized' } };
      }
      context.error?.('[emailListPost] error', err?.message || err);
      return {
        status: 500,
        jsonBody: { error: 'Unable to save email right now. Please try again.' },
      };
    }
  },
});
