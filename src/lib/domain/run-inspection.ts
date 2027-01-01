import { validateResult, type ReproductionPlan, type RunResult } from "./plan";

export const runStates = ["awaiting_approval", "queued", "running", "completed", "failed", "cancelled"] as const;
export type RunState = typeof runStates[number];
export type RunObservationKind = "not_recorded" | "assertions_passed" | "assertion_mismatch" | "execution_failed" | "cleanup_failed" | "lease_expired" | "unavailable";
export type RunHistoryFilter = RunState | "needs_attention";
export function needsAttention(status: RunState, kind: RunObservationKind): boolean {
  return status === "completed" && kind === "assertion_mismatch" || status === "failed" && (kind === "execution_failed" || kind === "cleanup_failed" || kind === "lease_expired");
}
export type RunObservation = { kind: RunObservationKind; assertions: RunResult["assertions"] | null };
export const runStateLabels: Record<RunState, string> = { awaiting_approval: "Awaiting approval", queued: "Queued", running: "Running", completed: "Completed", failed: "Failed", cancelled: "Cancelled" };
export const observationLabels: Record<RunObservationKind, string> = { not_recorded: "No assertion result recorded", assertions_passed: "Assertions passed", assertion_mismatch: "Assertion mismatch", execution_failed: "Execution failed", cleanup_failed: "Cleanup failed", lease_expired: "Lease expired (recorded)", unavailable: "Observation unavailable" };
export const lifecycleEvents = ["run.requested", "verification.requested", "run.approved", "run.claimed", "run.validating", "run.executing", "run.cleanup", "run.recording", "run.completed", "run.failed", "run.expired", "run.cancelled"] as const;
export type RunEventKind = typeof lifecycleEvents[number];
export const runEventLabels: Record<RunEventKind, string> = { "run.requested": "Run requested", "verification.requested": "Verification relationship recorded", "run.approved": "Independent approval recorded", "run.claimed": "Run claimed", "run.validating": "Plan validation started", "run.executing": "Browser execution started", "run.cleanup": "Browser cleanup started", "run.recording": "Outcome recording started", "run.completed": "Run completed", "run.failed": "Run failure recorded", "run.expired": "Lease expiry recorded", "run.cancelled": "Run cancelled" };

/** Observations never turn elapsed client time, completion, or missing data into verification. */
export function inspectObservation(input: { status: RunState; plan: ReproductionPlan | null; result?: RunResult; failureCode?: string }): RunObservation {
  if (input.status === "failed") {
    const code = input.failureCode;
    return { kind: code === "execution_failed" || code === "cleanup_failed" || code === "lease_expired" ? code : "unavailable", assertions: null };
  }
  if (input.status !== "completed") return { kind: "not_recorded", assertions: null };
  if (input.plan && input.result) {
    try {
      const result = validateResult(input.plan, input.result);
      return { kind: result.assertions.every((assertion) => assertion.passed) ? "assertions_passed" : "assertion_mismatch", assertions: result.assertions };
    } catch { /* Invalid observations are withheld, not silently repaired or labeled successful. */ }
  }
  return { kind: "unavailable", assertions: null };
}
