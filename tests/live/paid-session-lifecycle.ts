import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

type ObservationOptions = {
  check: () => Promise<void>;
  heartbeat: () => Promise<void>;
  close: () => Promise<void>;
  minimumMs?: number;
  signal?: AbortSignal;
  onTick?: (elapsedMs: number) => void;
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
  try {
    try { options.signal?.throwIfAborted(); await options.check(); result.checksPassed = true; }
    catch { /* Preserve a failed assertion without turning it into success or replaying it. */ }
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
    } catch { /* An interrupted or disconnected browser cannot establish the requested duration. */ }
  } finally {
    result.durationMs = Math.floor(now() - startedAt);
    result.minimumDurationMet = result.observationComplete && result.durationMs >= minimumMs;
    try { await options.close(); result.cleanupConfirmed = true; }
    catch { /* Cleanup failure is reported separately from assertion and duration outcomes. */ }
  }
  return result;
}
