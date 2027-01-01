import { z } from "zod";
import { VIDEO_CHUNK_BYTES } from "../domain/replay-video";
import { resultSchema } from "../domain/plan";
import { sessionUpdateSchema } from "../domain/session-recovery";
import { dispatchPolicySchema, executionStageSchema } from "../domain/dispatch";
import { bounded, localWorkerOrigin, teamIdSchema, WorkerError, workerFailureSchema, workerIdSchema, workerSecretSchema } from "../domain/worker";
import type { WorkerBroker, WorkerSession } from "./worker-broker";

type Environment = Record<string, string | undefined>;
const emptySchema = z.object({}).strict();
const pairSchema = z.object({ runId: teamIdSchema.optional(), dispatch: dispatchPolicySchema.optional() }).strict().refine(value => !(value.runId && value.dispatch));
const requestSchema = z.object({ requestId: workerIdSchema }).strict();
const approvalSchema = requestSchema.extend({ comparison: z.string().regex(/^[A-F0-9]{4}-[A-F0-9]{4}$/), teamId: teamIdSchema }).strict();
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const response = (body: unknown, status = 200): Response => Response.json(body, { status, headers });
const statuses = { DISABLED: 404, INVALID_REQUEST: 400, INVALID_CREDENTIAL: 401, PAIRING_UNAVAILABLE: 410, FORBIDDEN: 403, UNAUTHENTICATED: 401, INVALID_STATE: 409, RATE_LIMITED: 429, REAUTH_REQUIRED: 409, BACKEND_UNAVAILABLE: 502, RECONCILE_REQUIRED: 409 } as const;

export function workerErrorResponse(error: unknown): Response {
  const code = error instanceof WorkerError ? error.code : error instanceof z.ZodError ? "INVALID_REQUEST" : "BACKEND_UNAVAILABLE";
  return response({ error: code }, statuses[code]);
}

export function guardWorkerRequest(request: Request, mode: "cli" | "browser", env: Environment = process.env): void {
  if (env.REPRORELAY_ENABLE_WORKER_BROKER !== "true" || env.NODE_ENV !== "production" ||
      (env.WEB_CONCURRENCY && env.WEB_CONCURRENCY !== "1") || env.NODE_UNIQUE_ID ||
      ["VERCEL", "NETLIFY", "CF_PAGES", "AWS_LAMBDA_FUNCTION_NAME", "WEBSITE_INSTANCE_ID"].some((key) => env[key])) throw new WorkerError("DISABLED");
  const origin = localWorkerOrigin(env.REPRORELAY_WORKER_ORIGIN);
  const expected = new URL(origin);
  const url = new URL(request.url);
  // Next may construct an internal loopback request URL; Host must still match explicit configuration exactly.
  localWorkerOrigin(url.origin);
  if (url.port !== expected.port || request.headers.get("host") !== expected.host || request.headers.has("forwarded")) throw new WorkerError("FORBIDDEN");
  for (const [header, value] of [["x-forwarded-host", expected.host], ["x-forwarded-proto", "http"], ["x-forwarded-port", expected.port || "80"]]) {
    if (request.headers.has(header) && request.headers.get(header) !== value) throw new WorkerError("FORBIDDEN");
  }
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor && !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(forwardedFor)) throw new WorkerError("FORBIDDEN");
  if (mode === "cli") {
    if (request.headers.has("origin") || request.headers.has("cookie") || request.headers.has("sec-fetch-site")) throw new WorkerError("FORBIDDEN");
  } else {
    if (request.headers.has("authorization")) throw new WorkerError("FORBIDDEN");
    const site = request.headers.get("sec-fetch-site");
    if (site && !["same-origin", "none"].includes(site)) throw new WorkerError("FORBIDDEN");
    // Exact Origin plus non-simple JSON and no CORS is the mutation CSRF boundary.
    if (request.method !== "GET" && (request.headers.get("origin") !== origin || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")) throw new WorkerError("FORBIDDEN");
    if (request.headers.has("origin") && request.headers.get("origin") !== origin) throw new WorkerError("FORBIDDEN");
  }
}

function credential(request: Request): string {
  const value = request.headers.get("authorization");
  if (!value?.startsWith("Bearer ") || !workerSecretSchema.safeParse(value.slice(7)).success) throw new WorkerError("INVALID_CREDENTIAL");
  return value.slice(7);
}

async function json(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json" || !request.body) throw new WorkerError("INVALID_REQUEST");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    return await bounded((async () => {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8192) throw new WorkerError("INVALID_REQUEST");
        chunks.push(value);
      }
      try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; }
      catch { throw new WorkerError("INVALID_REQUEST"); }
    })(), 5000, "INVALID_REQUEST");
  } finally { void reader.cancel().catch(() => {}); }
}

async function videoChunk(request: Request): Promise<ArrayBuffer> {
  if (request.headers.get("content-type") !== "application/octet-stream" || !request.body) throw new WorkerError("INVALID_REQUEST");
  const reader = request.body.getReader();
  try {
    return await bounded((async () => {
      const parts: Uint8Array[] = []; let size = 0;
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        size += value.byteLength; if (size > VIDEO_CHUNK_BYTES) throw new WorkerError("INVALID_REQUEST"); parts.push(value);
      }
      if (!size) throw new WorkerError("INVALID_REQUEST");
      return Uint8Array.from(Buffer.concat(parts)).buffer;
    })(), 5000, "INVALID_REQUEST");
  } finally { void reader.cancel().catch(() => {}); }
}

export async function handleWorkerCli(request: Request, action: string, broker: WorkerBroker, env: Environment = process.env): Promise<Response> {
  try {
    guardWorkerRequest(request, "cli", env);
    if (request.method !== "POST") throw new WorkerError("INVALID_REQUEST");
    if (new URL(request.url).search) throw new WorkerError("INVALID_REQUEST");
    const secret = credential(request);
    if (action === "video-chunk") {
      if (env.REPRORELAY_ENABLE_REPLAY_VIDEO !== "true" || env.REPRORELAY_ENABLE_ANCHOR !== "true") throw new WorkerError("DISABLED");
      await broker.videoOperation(secret, "append", await videoChunk(request));
      return response({ ok: true });
    }
    const body = await json(request);
    switch (action) {
      case "pair": { const scope = pairSchema.parse(body); return response(broker.create(secret, scope.runId, scope.dispatch), 201); }
      case "redeem": {
        const { requestId } = requestSchema.parse(body);
        const grant = broker.redeem(requestId, secret);
        return response(grant, grant.status === "pending" ? 202 : 200);
      }
      case "cancel": broker.cancel(requestSchema.parse(body).requestId, secret); break;
      case "claim": {
        const { recordVideo } = z.object({ recordVideo: z.literal(true).optional() }).strict().parse(body);
        if (env.REPRORELAY_ENABLE_ANCHOR !== "true") throw new WorkerError("DISABLED");
        if (recordVideo && env.REPRORELAY_ENABLE_REPLAY_VIDEO !== "true") throw new WorkerError("DISABLED");
        return response({ run: await broker.claim(secret, recordVideo) });
      }
      case "video-begin":
      case "video-finish": {
        emptySchema.parse(body);
        if (env.REPRORELAY_ENABLE_REPLAY_VIDEO !== "true" || env.REPRORELAY_ENABLE_ANCHOR !== "true") throw new WorkerError("DISABLED");
        await broker.videoOperation(secret, action === "video-begin" ? "begin" : "finish"); break;
      }
      case "session": await broker.session(secret, z.object({ update: sessionUpdateSchema }).strict().parse(body).update); break;
      case "complete": await broker.complete(secret, z.object({ result: resultSchema }).strict().parse(body).result); break;
      case "session": await broker.session(secret, z.object({ update: sessionUpdateSchema }).strict().parse(body).update); break;
      case "dispatch": emptySchema.parse(body); if (env.REPRORELAY_ENABLE_ANCHOR !== "true") throw new WorkerError("DISABLED"); await broker.startDispatch(secret); break;
      case "heartbeat": emptySchema.parse(body); if (env.REPRORELAY_ENABLE_ANCHOR !== "true") throw new WorkerError("DISABLED"); await broker.heartbeat(secret); break;
      case "progress": await broker.progress(secret, z.object({ stage: executionStageSchema }).strict().parse(body).stage); break;
      case "stop": emptySchema.parse(body); await broker.stopDispatch(secret); break;
      case "fail": await broker.fail(secret, z.object({ failureCode: workerFailureSchema }).strict().parse(body).failureCode); break;
      case "revoke": emptySchema.parse(body); broker.revoke(secret); break;
      default: throw new WorkerError("INVALID_REQUEST");
    }
    return response({ ok: true });
  } catch (error) { return workerErrorResponse(error); }
}

export async function handleWorkerBrowser(request: Request, action: string, broker: WorkerBroker, getSession: () => Promise<WorkerSession | null>, env: Environment = process.env): Promise<Response> {
  try {
    guardWorkerRequest(request, "browser", env);
    if ((request.method === "GET" && action !== "pairing") || (request.method !== "GET" && (request.method !== "POST" || !["approve", "revoke"].includes(action)))) throw new WorkerError("INVALID_REQUEST");
    const session = await getSession();
    if (!session) throw new WorkerError("UNAUTHENTICATED");
    if (request.method === "GET") {
      const url = new URL(request.url);
      if ([...url.searchParams.keys()].some((key) => key !== "requestId") || url.searchParams.getAll("requestId").length !== 1) throw new WorkerError("INVALID_REQUEST");
      const id = workerIdSchema.parse(url.searchParams.get("requestId"));
      return response({ ...await broker.context(id, session), executionEnabled: env.REPRORELAY_ENABLE_ANCHOR === "true" });
    }
    if (new URL(request.url).search) throw new WorkerError("INVALID_REQUEST");
    const body = await json(request);
    if (action === "approve") {
      const { requestId, comparison, teamId } = approvalSchema.parse(body);
      await broker.approve(requestId, comparison, teamId, session);
    } else broker.revokeForSession(requestSchema.parse(body).requestId, session.sessionId);
    return response({ ok: true });
  } catch (error) { return workerErrorResponse(error); }
}
