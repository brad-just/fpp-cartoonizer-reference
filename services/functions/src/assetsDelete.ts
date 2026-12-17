// /services/functions/src/assetsDelete.ts
import {
  app,
  HttpRequest,
  HttpResponseInit,
  InvocationContext,
} from "@azure/functions";
import { deleteByIds, deleteByPetId } from '@petapp/common';
import { requireAccountIds, AccountResolutionError } from './util/headers';

type DeleteRequestBody = { petId?: unknown; ids?: unknown; deletedBy?: unknown };

function isString(x: unknown): x is string {
  return typeof x === "string";
}
function isStringArray(x: unknown): x is string[] {
  return Array.isArray(x) && x.every(isString);
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

app.http("assets-delete", {
  methods: ["POST"], // add "DELETE" if you want
  authLevel: "anonymous",
  route: "assets/delete",
  handler: async (req: HttpRequest, ctx: InvocationContext): Promise<HttpResponseInit> => {
    const isLocal =
      (process.env.AZURE_FUNCTIONS_ENVIRONMENT || "").toLowerCase() === "development" ||
      !process.env.WEBSITE_INSTANCE_ID;

    let phase = "start";
    try {
      // 1) Resolve accountId with clear error reporting
      phase = "resolveAccountId";
      let accountIds: string[];
      try {
        accountIds = await requireAccountIds(req);
      } catch (e: any) {
        if (e instanceof AccountResolutionError) {
          return { status: 401, jsonBody: { error: 'unauthorized' }, headers: { 'www-authenticate': 'Bearer' } };
        }
        return {
          status: 500,
          jsonBody: { error: "accountId not resolved", phase, detail: isLocal ? (e?.message || String(e)) : undefined },
        };
      }

      // 2) Parse JSON body
      phase = "parseBody";
      let body: DeleteRequestBody = {};
      try {
      const parsed: unknown = await req.json(); // <-- unknown by design
      if (!isRecord(parsed)) {
          return {
          status: 400,
          jsonBody: { error: "Invalid JSON body (expected an object)", phase },
          };
      }
      body = parsed as DeleteRequestBody;
      } catch (e: any) {
      return {
          status: 400,
          jsonBody: { error: "Invalid JSON body", phase, detail: isLocal ? (e?.message || String(e)) : undefined },
      };
      }

      // 3) deletedBy (optional) — accept only strings
      phase = "deriveDeletedBy";
      const headerUser =
        (req.headers.get?.("x-user-id") || req.headers.get?.("x-ms-client-principal-id")) ?? undefined;
      const deletedBy = isString(body.deletedBy) && body.deletedBy.trim()
        ? body.deletedBy.trim()
        : (isString(headerUser) && headerUser.trim()) || accountIds[0];

      // 4) Dispatch
      // 4a) petId branch
      if (isString(body.petId) && body.petId.trim()) {
        phase = "deleteByPetId";
        const petId = body.petId.trim();
        let total = 0;
        for (const accountId of accountIds) {
          const results = await deleteByPetId(petId, accountId, deletedBy);
          total += results.length;
        }
        return { status: 200, jsonBody: { ok: true, mode: "petId", petId, count: total } };
      }

      // 4b) ids[] branch
      if (isStringArray(body.ids) && body.ids.length > 0) {
        phase = "deleteByIds";
        const ids = body.ids.filter(Boolean);
        let total = 0;
        for (const accountId of accountIds) {
          const results = await deleteByIds(ids, accountId, deletedBy);
          total += results.length;
        }
        return { status: 200, jsonBody: { ok: true, mode: "ids", count: total } };
      }

      // 4c) bad input
      return {
        status: 400,
        jsonBody: { error: "Provide either { petId: string } or { ids: string[] }", phase: "validate" },
      };
    } catch (err: any) {
      // 5) Unhandled errors: include phase to pinpoint failure
      ctx.error?.(`[assets-delete] ${phase}: ${err?.message || String(err)}`);
      return {
        status: 500,
        jsonBody: {
          error: "Internal error",
          phase,
          detail: isLocal ? (err?.message || String(err)) : undefined,
        },
      };
    }
  },
});
