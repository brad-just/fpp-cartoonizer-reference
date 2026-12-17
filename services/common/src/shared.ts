import type { HttpRequest, HttpResponseInit } from "@azure/functions";

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): HttpResponseInit => ({
  status,
  jsonBody: body,
  headers: { "Content-Type": "application/json", ...headers },
});

export const ok = (body: unknown, headers?: Record<string, string>) => json(200, body, headers ?? {});
export const created = (body: unknown) => json(201, body);
export const accepted = (body: unknown) => json(202, body);
export const badRequest = (message = "Bad Request") => json(400, { code: "bad_request", message });
export const unauthorized = () => json(401, { code: "unauthorized", message: "Missing/invalid token" });
export const notFound = () => json(404, { code: "not_found", message: "Not found" });

export function requireAuth(req: HttpRequest) {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return null;
  // Stub user
  return { id: "demo-user", email: "demo@example.com", displayName: "Demo" };
}
