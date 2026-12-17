import { app, HttpRequest, HttpResponseInit } from '@azure/functions';

export async function healthz(_: HttpRequest): Promise<HttpResponseInit> {
  return { jsonBody: { ok: true, time: new Date().toISOString() } };
}
export async function health(_: HttpRequest): Promise<HttpResponseInit> {
  return { status: 200, body: 'ok', headers: { 'content-type': 'text/plain; charset=utf-8' } };
}

app.http('healthz', { route: 'healthz', methods: ['GET'], authLevel: 'anonymous', handler: healthz });
app.http('health',  { route: 'health',  methods: ['GET'], authLevel: 'anonymous', handler: health });