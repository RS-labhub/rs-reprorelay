import { z } from "zod";
import { bounded, REPORT_BUDGET_MS, teamIdSchema, WorkerError } from "../domain/worker";
import { MAX_CLEANUP_ATTEMPTS, providerSessionIdSchema } from "../domain/session-recovery";
import { guardWorkerRequest, workerErrorResponse } from "./worker-http";
import type { WorkerSession } from "./worker-broker";

export interface RecoveryScope { teamId: string; runId: string }
export interface CleanupReservation { sessionId: string; attempt: number }
export interface RecoveryOperations {
  reserve(session: WorkerSession, scope: RecoveryScope): Promise<CleanupReservation>;
  end(sessionId: string): Promise<void>;
  finish(session: WorkerSession, scope: RecoveryScope, attempt: number, closed: boolean): Promise<void>;
}
const reservationSchema = z.object({ sessionId: providerSessionIdSchema, attempt: z.number().int().min(1).max(MAX_CLEANUP_ATTEMPTS) }).strict();
const requestSchema = z.object({ teamId: teamIdSchema, runId: teamIdSchema, cleanupReviewed: z.literal(true) }).strict();

/** One exact-session deletion per explicit request. A timeout never triggers another request. */
export async function handleSessionRecovery(request: Request, getSession: () => Promise<WorkerSession | null>, operations: RecoveryOperations, env: Record<string, string | undefined> = process.env): Promise<Response> {
  try {
    guardWorkerRequest(request, "browser", env);
    if (env.REPRORELAY_ENABLE_SESSION_CLEANUP !== "true") throw new WorkerError("DISABLED");
    if (request.method !== "POST" || new URL(request.url).search) throw new WorkerError("INVALID_REQUEST");
    const session = await getSession();
    if (!session) throw new WorkerError("UNAUTHENTICATED");
    if (!request.body) throw new WorkerError("INVALID_REQUEST");
    const reader = request.body.getReader();
    let input: unknown;
    try {
      input = await bounded((async () => {
        const chunks: Uint8Array[] = [];
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 1024) throw new WorkerError("INVALID_REQUEST");
          chunks.push(value);
        }
        try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; }
        catch { throw new WorkerError("INVALID_REQUEST"); }
      })(), 5000, "INVALID_REQUEST");
    } finally { void reader.cancel().catch(() => {}); }
    const { teamId, runId } = requestSchema.parse(input);
    const scope = { teamId, runId };
    // A lost reservation acknowledgement consumes an attempt but grants no local DELETE authority.
    const reserved = reservationSchema.parse(await bounded(operations.reserve(session, scope), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"));
    let closed = false;
    try { await bounded(operations.end(reserved.sessionId), 15_000, "RECONCILE_REQUIRED"); closed = true; }
    catch { /* Keep the durable uncertainty and session ID available for explicit reconciliation. */ }
    try { await bounded(operations.finish(session, scope, reserved.attempt, closed), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"); }
    catch { throw new WorkerError("RECONCILE_REQUIRED"); }
    if (!closed) throw new WorkerError("RECONCILE_REQUIRED");
    return Response.json({ teamId, runId, state: "closed" }, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return workerErrorResponse(error); }
}
