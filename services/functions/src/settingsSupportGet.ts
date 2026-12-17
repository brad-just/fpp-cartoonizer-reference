import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { requireIdentity } from './http/withAuth';
import type { AnyIdentity } from './auth/identity';
import { AccountResolutionError, requireAccountId } from './util/headers';
import { getBusinessSettings } from './db/settings';

async function handler(req: HttpRequest, ctx: InvocationContext, _identity: AnyIdentity) {
  try {
    await requireAccountId(req);
  } catch (err) {
    if (err instanceof AccountResolutionError) {
      return { status: 401, jsonBody: { error: 'unauthorized' } };
    }
    ctx.error?.('[settingsSupport] account resolve failed', err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }

  try {
    const settings = await getBusinessSettings();
    const supportEmail = settings?.returnAddress?.email?.trim() || null;
    return {
      status: 200,
      jsonBody: {
        supportEmail,
      },
    };
  } catch (err: any) {
    ctx.error?.('[settingsSupport] load failed', err?.message || err);
    return { status: 500, jsonBody: { error: 'server_error' } };
  }
}

app.http('settings-support-get', {
  route: 'settings/support',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: requireIdentity(handler),
});
