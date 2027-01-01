import { ConvexError } from "convex/values";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { MAX_EVIDENCE_BYTES } from "../src/lib/domain/evidence";
import { bounded, workerSecretSchema } from "../src/lib/domain/worker";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
async function body(request: Request, limit: number): Promise<ArrayBuffer> {
  if (!request.body) throw new ConvexError("INVALID_ARTIFACT_REQUEST");
  const reader = request.body.getReader();
  try {
    return await bounded((async () => {
      const parts: Uint8Array[] = []; let size = 0;
      while (true) {
        const next = await reader.read(); if (next.done) break;
        size += next.value.byteLength;
        if (size > limit) throw new ConvexError("INVALID_ARTIFACT_REQUEST");
        parts.push(next.value);
      }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
      return bytes.buffer;
    })(), 5000, "INVALID_REQUEST");
  } finally { void reader.cancel().catch(() => {}); }
}

export const handle = httpAction(async (ctx, request): Promise<Response> => {
  try {
    // A machine-only endpoint. Browser sessions authorize grants through normal Convex auth.
    if (request.headers.has("origin") || request.headers.has("cookie") || request.headers.has("sec-fetch-site")) return json({ error: "ARTIFACT_ACCESS_DENIED" }, 401);
    if (new URL(request.url).search) return json({ error: "INVALID_ARTIFACT_REQUEST" }, 400);
    const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    if (!workerSecretSchema.safeParse(token).success) return json({ error: "ARTIFACT_ACCESS_DENIED" }, 401);
    const requestHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token!))), byte => byte.toString(16).padStart(2, "0")).join("");
    const operation = new URL(request.url).pathname.split("/").at(-1);
    if (operation === "upload") {
      // Reject unknown, revoked, expired, consumed or read-only grants before buffering any image.
      await ctx.runQuery(internal.artifactDelivery.context, { requestHash, checkedAt: Date.now() });
      if (request.headers.get("content-type") !== "image/png") return json({ error: "INVALID_ARTIFACT_REQUEST" }, 400);
      return json(await ctx.runMutation(internal.artifactDelivery.deliver, { requestHash, png: await body(request, MAX_EVIDENCE_BYTES) }));
    }
    if (request.headers.get("content-type") !== "application/json" || new TextDecoder().decode(await body(request, 2)) !== "{}") return json({ error: "INVALID_ARTIFACT_REQUEST" }, 400);
    // The fresh action-side clock is internal, so query caching cannot outlive a grant deadline.
    if (operation === "context") return json(await ctx.runQuery(internal.artifactDelivery.context, { requestHash, checkedAt: Date.now() }));
    if (operation === "status") return json(await ctx.runQuery(internal.artifactDelivery.status, { requestHash, checkedAt: Date.now() }));
    return json({ error: "INVALID_ARTIFACT_REQUEST" }, 400);
  } catch (error) {
    const code = error instanceof ConvexError && typeof error.data === "string" ? error.data : "";
    if (["ARTIFACT_ACCESS_DENIED", "FORBIDDEN", "UNAUTHENTICATED", "NOT_FOUND", "TEAM_DELETED"].includes(code)) return json({ error: "ARTIFACT_ACCESS_DENIED" }, 401);
    if (["ARTIFACT_ALREADY_SUBMITTED", "ARTIFACT_CONFLICT", "EVIDENCE_LIMIT", "INVALID_ARTIFACT_CONTEXT", "INVALID_RUN_CONTEXT", "COMPLETED_RUN_REQUIRED", "TERMINAL_RUN_REQUIRED"].includes(code)) return json({ error: "RECONCILE_REQUIRED" }, 409);
    if (["INVALID_ARTIFACT_REQUEST", "INVALID_EVIDENCE_PNG"].includes(code) || error instanceof Error && error.message === "INVALID_REQUEST") return json({ error: "INVALID_ARTIFACT_REQUEST" }, 400);
    return json({ error: "RECONCILE_REQUIRED" }, 503);
  }
});
