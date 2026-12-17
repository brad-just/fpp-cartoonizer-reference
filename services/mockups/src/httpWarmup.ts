import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';

/**
 * Lightweight HTTP warmup endpoint to keep the function app warm.
 * Called periodically during cartoon processing to prevent cold starts
 * when mockups are eventually requested.
 */
export async function httpWarmup(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  context.log('[warmup] received warmup request', {
    method: request.method,
    url: request.url,
  });

  return {
    status: 200,
    jsonBody: {
      status: 'warm',
      timestamp: new Date().toISOString(),
    },
  };
}

app.http('warmup', {
  methods: ['GET', 'POST', 'OPTIONS'],
  authLevel: 'anonymous',
  route: 'warmup',
  handler: httpWarmup,
});
