import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { handleExecutionAvailability } from "@/lib/factory/execution-availability";
import { currentWorkerSession } from "@/lib/integrations/worker-server";
import { REPORT_BUDGET_MS, WorkerError } from "@/lib/domain/worker";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return handleExecutionAvailability(request, currentWorkerSession, async (session, scope) => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) throw new WorkerError("BACKEND_UNAVAILABLE");
    const client = new ConvexHttpClient(url, { auth: session.accessToken, logger: false, fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(REPORT_BUDGET_MS) }) });
    const result = await client.query(api.runs.execution, { teamId: scope.teamId as Id<"teams">, runId: scope.runId as Id<"runs">, checkedAt: Date.now() });
    if (result.teamId !== scope.teamId || result.runId !== scope.runId) throw new WorkerError("FORBIDDEN");
  });
}
