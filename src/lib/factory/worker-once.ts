import { buildPlan, validateResult, type ReproductionPlan, type RunResult } from "../domain/plan";
import { bounded, BROWSER_BUDGET_MS, CLEANUP_BUDGET_MS, localWorkerOrigin, REPORT_BUDGET_MS, teamIdSchema, WorkerError, type WorkerFailure, type WorkerRun } from "../domain/worker";
import { AnchorError } from "../integrations/anchor";
import { workerArtifactDirectory } from "./worker-artifact";
import type { ExecutionStage } from "../domain/dispatch";
import type { SessionLifecycle, SessionUpdate } from "../domain/session-recovery";
import type { ReplayVideoSink } from "./worker-video";

export interface WorkerOperations {
  claim(): Promise<WorkerRun | null>;
  complete(result: RunResult): Promise<void>;
  fail(code: WorkerFailure): Promise<void>;
  progress?(stage: ExecutionStage): Promise<void>;
  session?(update: SessionUpdate): Promise<void>;
  uploadVideo?(bytes: ArrayBuffer): Promise<void>;
}

export function requireWorkerExecution(inputArgs: string[], env: Record<string, string | undefined>): { runId?: string; recordVideo?: true } {
  const recordVideo = inputArgs.at(-1) === "--record-video";
  const args = recordVideo ? inputArgs.slice(0, -1) : inputArgs;
  const scoped = args.length === 3 && args[1] === "--run-id" && teamIdSchema.safeParse(args[2]).success;
  if ((!scoped && args.length !== 1) || args[0] !== "--execute" || env.REPRORELAY_ENABLE_ANCHOR !== "true" || !env.ANCHORBROWSER_API_KEY || env.REPRORELAY_ENABLE_WORKER_BROKER !== "true") throw new WorkerError("DISABLED");
  localWorkerOrigin(env.REPRORELAY_WORKER_ORIGIN);
  if (recordVideo && (!scoped || env.REPRORELAY_ENABLE_REPLAY_VIDEO !== "true")) throw new WorkerError("DISABLED");
  return { ...(scoped ? { runId: args[2] } : {}), ...(recordVideo ? { recordVideo: true as const } : {}) };
}

export async function executeWorkerOnce(client: WorkerOperations, validate: (plan: ReproductionPlan) => Promise<ReproductionPlan>, execute: (plan: ReproductionPlan, outputDir: string, signal: AbortSignal, cleanup: () => Promise<void>, lifecycle?: SessionLifecycle, recording?: ReplayVideoSink) => Promise<RunResult>, externalSignal?: AbortSignal): Promise<"empty" | "completed"> {
  if (externalSignal?.aborted) throw new WorkerError("INVALID_STATE");
  let run: WorkerRun | null;
  try { run = await client.claim(); } catch { throw new WorkerError("RECONCILE_REQUIRED"); }
  if (!run) return "empty";
  if (client.progress) await client.progress("validating");
  let result: RunResult;
  let videoBytes: ArrayBuffer | undefined;
  try {
    const plan = buildPlan(run.plan);
    if (run.recordVideo && !client.uploadVideo) throw new WorkerError("DISABLED");
    const planned = buildPlan(await bounded(validate(plan), 5000, "INVALID_STATE"));
    if (JSON.stringify(plan) !== JSON.stringify(planned)) throw new WorkerError("INVALID_STATE");
    if (run.leaseUntil - Date.now() < BROWSER_BUDGET_MS + CLEANUP_BUDGET_MS + REPORT_BUDGET_MS + 5000 + (run.recordVideo ? 60_000 : 0)) throw new WorkerError("INVALID_STATE");
    const signal = AbortSignal.any([AbortSignal.timeout(BROWSER_BUDGET_MS), ...(externalSignal ? [externalSignal] : [])]);
    if (signal.aborted) throw new WorkerError("INVALID_STATE");
    if (client.progress) await client.progress("executing");
    const lifecycle: SessionLifecycle | undefined = client.session ? {
      creating: () => bounded(client.session!({ phase: "creating" }), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"),
      created: id => bounded(client.session!({ phase: "created", sessionId: id }), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"),
      closed: () => bounded(client.session!({ phase: "closed" }), REPORT_BUDGET_MS, "RECONCILE_REQUIRED"),
    } : undefined;
    result = validateResult(plan, await bounded(execute(planned, workerArtifactDirectory(run.id), signal, async () => { await client.progress?.("cleanup"); }, lifecycle, run.recordVideo ? { save: async bytes => { videoBytes = bytes; } } : undefined), BROWSER_BUDGET_MS + CLEANUP_BUDGET_MS, "RECONCILE_REQUIRED"));
  } catch (error) {
    if (client.progress && error instanceof WorkerError && error.code === "RECONCILE_REQUIRED") throw error;
    const code = error instanceof AnchorError ? error.code : "execution_failed";
    try { await client.fail(code); } catch { throw new WorkerError("RECONCILE_REQUIRED"); }
    throw new WorkerError("INVALID_STATE");
  }
  if (client.progress) await client.progress("recording");
  let videoUncertain = false;
  if (run.recordVideo) {
    try { if (!videoBytes) throw new Error(); await bounded(client.uploadVideo!(videoBytes), 60_000, "RECONCILE_REQUIRED"); }
    catch { videoUncertain = true; }
    finally { videoBytes = undefined; }
  }
  // A lost completion response may already represent a committed observation. Never follow it with fail/retry.
  try { await client.complete(result); } catch { throw new WorkerError("RECONCILE_REQUIRED"); }
  if (videoUncertain) throw new WorkerError("RECONCILE_REQUIRED");
  return "completed";
}
