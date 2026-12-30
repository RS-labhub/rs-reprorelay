// Unmounted handler: runtime configuration, verified auth, activation and transport wiring require separate review.
import { z } from "zod";
import { AuthorizationVerification, isProbeLoopbackOrigin, ProbeBoundaryError, type VerifiedProbeSession } from "./boundary";

export interface ProbeHttpConfiguration {
  enabled: boolean;
  production: boolean;
  singleProcess: boolean;
  hosted: boolean;
  workersDisabled: boolean;
  origin: string;
}
const configurationSchema = z.object({ enabled: z.literal(true), production: z.literal(true), singleProcess: z.literal(true), hosted: z.literal(false), workersDisabled: z.literal(true), origin: z.string() }).strict();
const caseId = z.string().min(1).max(48).regex(/^[a-zA-Z0-9-]+$/);
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enroll") }).strict(),
  z.object({ action: z.literal("status") }).strict(),
  z.object({ action: z.literal("prepare"), caseId, reviewed: z.literal(true) }).strict(),
  z.object({ action: z.literal("execute"), caseId, nonce: z.string().uuid() }).strict(),
]);
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const response = (body: unknown, status = 200): Response => Response.json(body, { status, headers });

async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new ProbeBoundaryError("INVALID_REQUEST");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([(async () => {
      const chunks: Uint8Array[] = []; let bytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 4096) throw new ProbeBoundaryError("INVALID_REQUEST");
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    })(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ProbeBoundaryError("INVALID_REQUEST")), 5000); })]);
  } finally { if (timer) clearTimeout(timer); void reader.cancel().catch(() => {}); }
}

export async function handleAuthorizationVerification(
  request: Request,
  boundary: AuthorizationVerification,
  getVerifiedSession: () => Promise<VerifiedProbeSession | null>,
  configuration?: ProbeHttpConfiguration,
): Promise<Response> {
  try {
    const config = configurationSchema.safeParse(configuration);
    if (!config.success || !isProbeLoopbackOrigin(config.data.origin)) throw new ProbeBoundaryError("DISABLED");
    const url = new URL(request.url);
    if (request.method !== "POST" || url.search || url.hash) throw new ProbeBoundaryError("INVALID_REQUEST");
    if (url.origin !== config.data.origin || request.headers.get("host") !== new URL(config.data.origin).host ||
        request.headers.get("origin") !== config.data.origin || request.headers.has("authorization") ||
        [...request.headers.keys()].some(key => key === "forwarded" || key.startsWith("x-forwarded-")) ||
        (request.headers.has("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") ||
        request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new ProbeBoundaryError("FORBIDDEN");
    boundary.assertOrigin(config.data.origin);
    const payload = bodySchema.parse(await readBody(request));
    // This callback must validate a genuine server-held WorkOS session; HTTP input never supplies credentials.
    let session: VerifiedProbeSession | null;
    try { session = await getVerifiedSession(); }
    catch { boundary.suspendForSessionLoss(); throw new ProbeBoundaryError("UNAUTHENTICATED"); }
    if (!session) { boundary.suspendForSessionLoss(); throw new ProbeBoundaryError("UNAUTHENTICATED"); }
    switch (payload.action) {
      case "enroll": return response(boundary.enroll(session));
      case "status": return response(boundary.status(session));
      case "prepare": return response(boundary.prepare(session, payload.caseId, payload.reviewed));
      case "execute": return response(await boundary.execute(session, payload.caseId, payload.nonce));
    }
  } catch (error) {
    const code = error instanceof ProbeBoundaryError ? error.code : error instanceof z.ZodError || error instanceof SyntaxError ? "INVALID_REQUEST" : "UNAUTHENTICATED";
    const status = { DISABLED: 404, INVALID_REQUEST: 400, FORBIDDEN: 403, UNAUTHENTICATED: 401, RECONCILE_REQUIRED: 409, SPENT: 409, BUSY: 409 }[code];
    return response({ stage: "local_refused", code }, status);
  }
}
