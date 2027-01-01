import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import type { ObservationWindow } from "./diagnostic-reload";

export type ObservationFailure = {
  stage: "checks" | "observation" | "cleanup";
  reason: "check_failed" | "observation_interrupted" | "cancelled" | "cleanup_failed";
};

type ObservationOptions = {
  check: (window: ObservationWindow) => Promise<void>;
  heartbeat: () => Promise<void>;
  close: () => Promise<void>;
  minimumMs?: number;
  signal?: AbortSignal;
  onTick?: (elapsedMs: number) => void;
  onFailure?: (failure: ObservationFailure) => void;
  now?: () => number;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

/** Test-operator helper: a failed assertion does not skip an explicitly requested observation window. */
export async function observePaidSession(options: ObservationOptions) {
  const minimumMs = options.minimumMs ?? 65_000;
  if (!Number.isFinite(minimumMs) || minimumMs < 60_000 || minimumMs > 90_000) throw new Error("INVALID_OBSERVATION_WINDOW");
  const now = options.now ?? (() => performance.now());
  const wait = options.wait ?? (async (ms: number, signal?: AbortSignal) => { await delay(ms, undefined, { signal }); });
  const startedAt = now();
  const result = { checksPassed: false, observationComplete: false, durationMs: 0, minimumDurationMet: false, cleanupConfirmed: false };
  const report = (failure: ObservationFailure) => {
    try { options.onFailure?.(failure); }
    catch { /* A diagnostic sink cannot skip observation or cleanup. */ }
  };
  try {
    try { options.signal?.throwIfAborted(); await options.check({ now, deadlineAt: startedAt + minimumMs, signal: options.signal }); result.checksPassed = true; }
    catch { report({ stage: "checks", reason: options.signal?.aborted ? "cancelled" : "check_failed" }); }
    try {
      while (now() - startedAt < minimumMs) {
        options.signal?.throwIfAborted();
        await options.heartbeat();
        const elapsed = now() - startedAt;
        if (elapsed < minimumMs) await wait(Math.min(10_000, minimumMs - elapsed), options.signal);
        options.onTick?.(Math.floor(now() - startedAt));
      }
      options.signal?.throwIfAborted();
      await options.heartbeat();
      result.observationComplete = true;
    } catch { report({ stage: "observation", reason: options.signal?.aborted ? "cancelled" : "observation_interrupted" }); }
  } finally {
    result.durationMs = Math.floor(now() - startedAt);
    result.minimumDurationMet = result.observationComplete && result.durationMs >= minimumMs;
    try { await options.close(); result.cleanupConfirmed = true; }
    catch { report({ stage: "cleanup", reason: "cleanup_failed" }); }
  }
  return result;
}
