import { z } from "zod";
import { buildPlan, planSchema, resultSchema, validateResult } from "./plan";
import { inspectObservation } from "./run-inspection";

const recordedFailureSchema = z.enum(["execution_failed", "cleanup_failed", "lease_expired"]);
const boundedPlanSchema = planSchema.superRefine((plan, ctx) => {
  try { buildPlan(plan); }
  catch { ctx.addIssue({ code: "custom", message: "A valid bounded reproduction plan is required" }); }
});

// Pure data contracts only. These values cannot authorize a team operation or execution.
export const recordedRunInputSchema = z.discriminatedUnion("status", [
  z.object({ version: z.literal(1), status: z.literal("completed"), plan: boundedPlanSchema, result: resultSchema }).strict(),
  z.object({ version: z.literal(1), status: z.literal("failed"), plan: boundedPlanSchema, failureCode: recordedFailureSchema }).strict(),
]).superRefine((input, ctx) => {
  if (input.status !== "completed") return;
  try { validateResult(input.plan, input.result); }
  catch { ctx.addIssue({ code: "custom", path: ["result"], message: "Every approved assertion must be recorded once in action order" }); }
});
export type RecordedRunInput = z.infer<typeof recordedRunInputSchema>;

export const recordedObservationSummarySchema = z.discriminatedUnion("status", [
  z.object({
    version: z.literal(1), source: z.literal("recorded_observations"), status: z.literal("completed"),
    observation: z.enum(["assertions_passed", "assertion_mismatch"]), assertions: resultSchema.shape.assertions,
    assertionCount: z.number().int().min(1).max(12), passedCount: z.number().int().min(0).max(12), failedCount: z.number().int().min(0).max(12),
  }).strict(),
  z.object({
    version: z.literal(1), source: z.literal("recorded_observations"), status: z.literal("failed"),
    observation: recordedFailureSchema, assertions: z.null(),
  }).strict(),
]).superRefine((summary, ctx) => {
  if (summary.status !== "completed") return;
  const passed = summary.assertions.filter(assertion => assertion.passed).length;
  const failed = summary.assertions.length - passed;
  if (summary.assertionCount !== summary.assertions.length || summary.passedCount !== passed || summary.failedCount !== failed ||
      summary.observation !== (failed ? "assertion_mismatch" : "assertions_passed") ||
      summary.assertions.some((assertion, index, assertions) => index > 0 && assertion.step <= assertions[index - 1].step)) {
    ctx.addIssue({ code: "custom", message: "Summary must agree with ordered recorded assertions" });
  }
});
export type RecordedObservationSummary = z.infer<typeof recordedObservationSummarySchema>;

/** Validates recorded data, not identity, approval, actual execution or a verified fix. */
export function summarizeRecordedRun(input: unknown): RecordedObservationSummary {
  const recorded = recordedRunInputSchema.parse(input);
  const observation = inspectObservation(recorded);
  if (recorded.status === "failed") {
    return recordedObservationSummarySchema.parse({ version: 1, source: "recorded_observations", status: "failed", observation: observation.kind, assertions: null });
  }
  const assertions = recorded.result.assertions;
  const passedCount = assertions.filter(assertion => assertion.passed).length;
  return recordedObservationSummarySchema.parse({
    version: 1, source: "recorded_observations", status: "completed", observation: observation.kind,
    assertions, assertionCount: assertions.length, passedCount, failedCount: assertions.length - passedCount,
  });
}
