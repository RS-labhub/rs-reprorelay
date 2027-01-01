import { executionScopeSchema, type ExecutionScope } from "../domain/execution-availability";
import { bounded, REPORT_BUDGET_MS, WorkerError } from "../domain/worker";
import type { WorkerSession } from "./worker-broker";
import { guardWorkerRequest, workerErrorResponse } from "./worker-http";

/** Gate visibility is a read, never worker presence, a reservation, a claim or execution permission. */
export async function handleExecutionAvailability(request: Request, getSession: () => Promise<WorkerSession | null>, authorize: (session: WorkerSession, scope: ExecutionScope) => Promise<void>, env: Record<string, string | undefined> = process.env): Promise<Response> {
  try {
    guardWorkerRequest(request, "browser", env);
    if (request.method !== "GET") throw new WorkerError("INVALID_REQUEST");
    const url = new URL(request.url);
    if ([...url.searchParams.keys()].some(key => !["teamId", "runId"].includes(key)) || ["teamId", "runId"].some(key => url.searchParams.getAll(key).length !== 1)) throw new WorkerError("INVALID_REQUEST");
    const scope = executionScopeSchema.parse(Object.fromEntries(url.searchParams));
    const session = await getSession();
    if (!session) throw new WorkerError("UNAUTHENTICATED");
    await bounded(authorize(session, scope), REPORT_BUDGET_MS, "BACKEND_UNAVAILABLE");
    return Response.json({ ...scope, gate: env.REPRORELAY_ENABLE_ANCHOR === "true" ? "enabled" : "disabled", worker: "unconfirmed" }, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return workerErrorResponse(error); }
}
