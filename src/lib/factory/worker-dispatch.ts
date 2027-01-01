import { setTimeout as wait } from "node:timers/promises";
import { dispatchPolicySchema, DISPATCH_HEARTBEAT_MS, DISPATCH_POLL_MS, type DispatchPolicy } from "../domain/dispatch";
import { MIN_WORKER_LIFETIME_MS, WorkerError } from "../domain/worker";
import { executeWorkerOnce, requireWorkerExecution, type WorkerOperations } from "./worker-once";

export function requireDispatchExecution(args: string[], env: Record<string, string | undefined>): DispatchPolicy {
  if (args.length !== 3 || args[0] !== "--execute" || args[1] !== "--max-runs" || !/^[1-5]$/.test(args[2])) throw new WorkerError("DISABLED");
  requireWorkerExecution(["--execute"], env);
  return dispatchPolicySchema.parse({ maxRuns: Number(args[2]) });
}

export interface DispatchOperations extends WorkerOperations { startDispatch(): Promise<void>; heartbeat(): Promise<void> }

/** Only confirmed empty claims are polled. Any rejected operation stops the dispatch allowance. */
export async function dispatchApprovedRuns(client: DispatchOperations, policy: DispatchPolicy, expiresAt: number, validate: Parameters<typeof executeWorkerOnce>[1], execute: Parameters<typeof executeWorkerOnce>[2], signal?: AbortSignal): Promise<number> {
  dispatchPolicySchema.parse(policy);
  if (signal?.aborted || expiresAt - Date.now() < MIN_WORKER_LIFETIME_MS) throw new WorkerError("INVALID_STATE");
  await client.startDispatch();
  const controller = new AbortController();
  const active = AbortSignal.any([controller.signal, ...(signal ? [signal] : [])]);
  let heartbeatError = false;
  let completed = 0;
  const heartbeats = (async () => {
    try {
      while (!active.aborted) {
        await wait(DISPATCH_HEARTBEAT_MS, undefined, { signal: active });
        if (!active.aborted) await client.heartbeat();
      }
    } catch { if (!active.aborted) { heartbeatError = true; controller.abort(); } }
  })();
  try {
    while (!active.aborted && completed < policy.maxRuns && expiresAt - Date.now() >= MIN_WORKER_LIFETIME_MS) {
      const status = await executeWorkerOnce(client, validate, execute, active);
      if (heartbeatError) throw new WorkerError("RECONCILE_REQUIRED");
      if (status === "completed") completed++;
      else { try { await wait(DISPATCH_POLL_MS, undefined, { signal: active }); } catch { /* Checked below. */ } }
    }
    if (heartbeatError) throw new WorkerError("RECONCILE_REQUIRED");
    return completed;
  } finally { controller.abort(); await heartbeats; }
}
