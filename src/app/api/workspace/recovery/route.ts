import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { handleSessionRecovery } from "@/lib/factory/session-recovery";
import { currentWorkerSession } from "@/lib/integrations/worker-server";
import { AnchorBrowser } from "@/lib/integrations/anchor";
import { REPORT_BUDGET_MS, WorkerError } from "@/lib/domain/worker";

export const runtime = "nodejs";

function backend(token: string): ConvexHttpClient {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new WorkerError("BACKEND_UNAVAILABLE");
  return new ConvexHttpClient(url, { auth: token, logger: false, fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(REPORT_BUDGET_MS) }) });
}

export async function POST(request: Request): Promise<Response> {
  return handleSessionRecovery(request, currentWorkerSession, {
    async reserve(session, scope) {
      if (!process.env.ANCHORBROWSER_API_KEY) throw new WorkerError("DISABLED");
      return backend(session.accessToken).mutation(api.recovery.reserveCleanup, { teamId: scope.teamId as Id<"teams">, runId: scope.runId as Id<"runs"> });
    },
    async end(sessionId) { await new AnchorBrowser(process.env.ANCHORBROWSER_API_KEY ?? "").endSession(sessionId); },
    async finish(session, scope, attempt, closed) {
      await backend(session.accessToken).mutation(api.recovery.finishCleanup, { teamId: scope.teamId as Id<"teams">, runId: scope.runId as Id<"runs">, attempt, closed });
    },
  });
}
