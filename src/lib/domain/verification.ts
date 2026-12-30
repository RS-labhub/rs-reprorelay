import { buildPlan, validateResult, type ReproductionPlan, type RunResult } from "./plan";
import type { RunState } from "./run-inspection";

export type VerificationSource = {
  reportId: string; targetId: string; reportTitle: string; reportDescription: string;
  targetName: string; targetOrigin: string; targetEnabled: boolean;
  requestedBy: string; approvedBy: string; approvedAt: number; claimedBy: string; leaseUntil: number; completedAt: number;
  plan: ReproductionPlan; result: RunResult;
};
export type VerificationKind = "pending" | "verified" | "mismatch" | "execution_failed" | "cleanup_failed" | "lease_expired" | "cancelled" | "unavailable";
export type VerificationRow = { step: number; selector: string; expected: string; originalPassed: boolean; verificationPassed: boolean | null };
export const verificationLabels: Record<VerificationKind, string> = { pending: "Verification not completed", verified: "Verified assertions", mismatch: "Verification mismatch", execution_failed: "Verification execution failed", cleanup_failed: "Verification cleanup failed", lease_expired: "Verification lease expired (recorded)", cancelled: "Verification cancelled", unavailable: "Comparison unavailable" };

// Semantic snapshot equality only, not a signature or an execution attestation.
export function verificationSourceKey(source: VerificationSource): string {
  const plan = buildPlan(source.plan), result = validateResult(plan, source.result);
  return JSON.stringify([source.reportId, source.targetId, source.reportTitle, source.reportDescription, source.targetName, source.targetOrigin, source.targetEnabled, source.requestedBy, source.approvedBy, source.approvedAt, source.claimedBy, source.leaseUntil, source.completedAt, plan, result]);
}

export function compareVerification(input: { sourcePlan: ReproductionPlan; sourceResult: RunResult; plan: ReproductionPlan; status: RunState; result?: RunResult; failureCode?: string; independentCompletion: boolean }): { kind: VerificationKind; rows: VerificationRow[] } {
  try {
    const original = buildPlan(input.sourcePlan), plan = buildPlan(input.plan);
    const source = validateResult(original, input.sourceResult);
    if (source.assertions.every((assertion) => assertion.passed) || original.origin !== plan.origin || JSON.stringify(original.actions) !== JSON.stringify(plan.actions)) throw new Error();
    let kind: VerificationKind = "pending";
    let result: RunResult | undefined;
    if (input.status === "completed") {
      if (!input.result || input.failureCode || !input.independentCompletion) throw new Error();
      result = validateResult(plan, input.result);
      kind = result.assertions.every((assertion) => assertion.passed) ? "verified" : "mismatch";
    } else if (input.status === "failed") kind = input.failureCode === "execution_failed" || input.failureCode === "cleanup_failed" || input.failureCode === "lease_expired" ? input.failureCode : "unavailable";
    else if (input.status === "cancelled") kind = "cancelled";
    return { kind, rows: source.assertions.map((assertion) => {
      const action = original.actions[assertion.step];
      if (action.kind !== "assert_text") throw new Error();
      return { step: assertion.step, selector: action.selector, expected: action.expected, originalPassed: assertion.passed, verificationPassed: result?.assertions.find((item) => item.step === assertion.step)?.passed ?? null };
    }) };
  } catch { return { kind: "unavailable", rows: [] }; }
}
