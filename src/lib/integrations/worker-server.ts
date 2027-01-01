import { withAuth } from "@workos-inc/authkit-nextjs";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { WorkerError, REPORT_BUDGET_MS } from "../domain/worker";
import { WorkerBroker, type WorkerBackend, type WorkerSession } from "../factory/worker-broker";
import { verifyWorkerSession } from "./worker-session";

function client(token: string): ConvexHttpClient {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new WorkerError("BACKEND_UNAVAILABLE");
  // A fresh client per request, no provider logging, redirects, automatic mutation retries, or admin auth.
  return new ConvexHttpClient(url, { auth: token, logger: false, fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(REPORT_BUDGET_MS) }) });
}

const backend: WorkerBackend = {
  async session(token, runId, update) { await client(token).mutation(api.recovery.session, { runId: runId as Id<"runs">, update }); },
  async teams(token) {
    const memberships = await client(token).query(api.teams.mine, {});
    return memberships.flatMap(({ team, role }) => team ? [{ id: team._id, name: team.name, role }] : []);
  },
  async claim(token, teamId, runId) {
    const run = await client(token).mutation(api.runs.claimNext, { teamId: teamId as Id<"teams">, ...(runId === undefined ? {} : { runId: runId as Id<"runs"> }) });
    return run ? { id: run._id, plan: run.plan, leaseUntil: run.leaseUntil } : null;
  },
  async complete(token, runId, result) { await client(token).mutation(api.runs.complete, { runId: runId as Id<"runs">, result }); },
  async fail(token, runId, failureCode) { await client(token).mutation(api.runs.fail, { runId: runId as Id<"runs">, failureCode }); },
};

interface BrokerOwner { pid: number; revision: number; configuration: string; broker: WorkerBroker }
// A process-wide owner shared across Next route bundles, not independent module-local capability maps.
const globalBroker = globalThis as typeof globalThis & { __reprorelayLocalWorker?: BrokerOwner };
const revision = 4;

export function localWorkerBroker(): WorkerBroker {
  const configuration = JSON.stringify([process.env.REPRORELAY_WORKER_ORIGIN, process.env.NEXT_PUBLIC_CONVEX_URL, process.env.WORKOS_CLIENT_ID]);
  const old = globalBroker.__reprorelayLocalWorker;
  if (!old || old.pid !== process.pid || old.revision !== revision || old.configuration !== configuration) {
    old?.broker.clear();
    globalBroker.__reprorelayLocalWorker = { pid: process.pid, revision, configuration, broker: new WorkerBroker(backend) };
  }
  return globalBroker.__reprorelayLocalWorker!.broker;
}

export function revokeLocalWorkerSession(sessionId: string): void {
  // With pairing enabled, retain a bounded tombstone even if no capability exists yet: a concurrent
  // authenticated request may have passed AuthKit before sign-out and not entered approval.
  const broker = process.env.REPRORELAY_ENABLE_WORKER_BROKER === "true" ? localWorkerBroker() : globalBroker.__reprorelayLocalWorker?.broker;
  broker?.revokeSession(sessionId);
}

export async function currentWorkerSession(): Promise<WorkerSession | null> {
  return verifyWorkerSession(await withAuth(), process.env.WORKOS_CLIENT_ID);
}
