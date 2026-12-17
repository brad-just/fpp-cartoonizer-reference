import type { HttpRequest, InvocationContext } from '@azure/functions';

/** Require a header (case-insensitive). Throws if missing. */
export function requireHeader(req: HttpRequest, name: string): string {
  const v = req.headers.get(name) || req.headers.get(name.toLowerCase());
  if (!v) throw new Error(`Missing header: ${name}`);
  return v;
}

/** Read a route parameter from req.params or ctx.bindingData (Azure Functions v4 compat). */
export function getRouteParam(req: HttpRequest, ctx: InvocationContext, name: string): string {
  const fromReq = (req as any)?.params?.[name];
  const fromCtx = (ctx as any)?.bindingData?.[name];
  const val = (fromReq ?? fromCtx);
  return typeof val === 'string' ? val : '';
}

/** Parse JSON body with typing helper. */
export async function readJson<T = unknown>(req: HttpRequest): Promise<T> {
  return (await req.json()) as T;
}
