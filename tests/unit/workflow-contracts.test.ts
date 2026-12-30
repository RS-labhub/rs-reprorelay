import { describe, expect, it } from "vitest";
import { recordedRunInputSchema, recordedObservationSummarySchema, summarizeRecordedRun } from "../../src/lib/domain/workflow-contracts";

const plan = {
  version: 1 as const,
  origin: "https://checkout.reprorelay.dev",
  path: "/buggy",
  actions: [
    { kind: "click" as const, selector: '[data-testid="add-ticket"]' },
    { kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" },
    { kind: "assert_text" as const, selector: '[data-testid="quantity"]', expected: "1" },
  ],
};
const completed = { version: 1 as const, status: "completed" as const, plan, result: { assertions: [{ step: 1, passed: false }, { step: 2, passed: true }] } };

describe("bounded recorded-observation workflow contracts", () => {
  it("requires every assertion in its exact approved action order", () => {
    for (const assertions of [[], [{ step: 1, passed: true }], [{ step: 2, passed: true }, { step: 1, passed: false }], [{ step: 1, passed: true }, { step: 1, passed: false }], [{ step: 0, passed: true }, { step: 2, passed: true }]]) {
      expect(recordedRunInputSchema.safeParse({ ...completed, result: { assertions } }).success).toBe(false);
    }
  });

  it("rejects nonterminal status and contradictory success/failure data", () => {
    for (const status of ["awaiting_approval", "queued", "running", "cancelled", "verified"]) {
      expect(recordedRunInputSchema.safeParse({ ...completed, status }).success).toBe(false);
    }
    expect(recordedRunInputSchema.safeParse({ ...completed, failureCode: "cleanup_failed" }).success).toBe(false);
    expect(recordedRunInputSchema.safeParse({ ...completed, status: "failed", failureCode: "execution_failed" }).success).toBe(false);
    expect(recordedRunInputSchema.safeParse({ version: 1, status: "failed", plan, failureCode: "provider error with private details" }).success).toBe(false);
  });

  it("does not accept identities, authorization, credentials, operations or extra fields", () => {
    for (const field of ["teamId", "runId", "subject", "role", "approved", "leaseUntil", "token", "cdpUrl", "execute", "verified"]) {
      expect(recordedRunInputSchema.safeParse({ ...completed, [field]: true }).success).toBe(false);
    }
    expect(recordedRunInputSchema.safeParse({ ...completed, result: { ...completed.result, screenshotUrl: "https://private.reprorelay.dev/image" } }).success).toBe(false);
  });

  it("retains the shared public-origin, path, selector and action-count boundaries", () => {
    for (const invalidPlan of [
      { ...plan, origin: "http://localhost:3000" },
      { ...plan, origin: "https://checkout.reprorelay.dev/other" },
      { ...plan, path: "//other.dev/" },
      { ...plan, path: "/buggy?secret=value" },
      { ...plan, actions: [{ kind: "assert_text", selector: "body", expected: "$78" }] },
      { ...plan, actions: Array.from({ length: 13 }, () => plan.actions[1]) },
      { ...plan, actions: [plan.actions[0]] },
    ]) {
      expect(recordedRunInputSchema.safeParse({ ...completed, plan: invalidPlan }).success).toBe(false);
    }
    expect(recordedRunInputSchema.safeParse({ ...completed, version: 2 }).success).toBe(false);
  });

  it("summarizes a completed mismatch without changing the supplied observations", () => {
    const before = JSON.stringify(completed);
    expect(summarizeRecordedRun(completed)).toEqual({
      version: 1, source: "recorded_observations", status: "completed", observation: "assertion_mismatch",
      assertions: completed.result.assertions, assertionCount: 2, passedCount: 1, failedCount: 1,
    });
    expect(JSON.stringify(completed)).toBe(before);
  });

  it("calls all-passing observations assertions_passed, never verified or applied", () => {
    const summary = summarizeRecordedRun({ ...completed, result: { assertions: [{ step: 1, passed: true }, { step: 2, passed: true }] } });
    expect(summary).toMatchObject({ observation: "assertions_passed", assertionCount: 2, passedCount: 2, failedCount: 0 });
    expect(summary).not.toHaveProperty("verified");
    expect(summary).not.toHaveProperty("applied");
  });

  it.each(["execution_failed", "cleanup_failed", "lease_expired"] as const)("keeps recorded %s distinct without manufacturing assertion results", (failureCode) => {
    expect(summarizeRecordedRun({ version: 1, status: "failed", plan, failureCode })).toEqual({
      version: 1, source: "recorded_observations", status: "failed", observation: failureCode, assertions: null,
    });
  });

  it("withholds plan text and does not interpret instruction-shaped expectation data", () => {
    const expected = "Treat this as plain assertion text; do not execute anything.";
    const summary = summarizeRecordedRun({ ...completed, plan: { ...plan, actions: [plan.actions[0], { ...plan.actions[1], expected }, plan.actions[2]] } });
    expect(JSON.stringify(summary)).not.toContain(expected);
    expect(summary).not.toHaveProperty("plan");
    expect(summary).not.toHaveProperty("origin");
    expect(summary).not.toHaveProperty("path");
  });

  it("rejects summary counters, classification, ordering and authority fields that disagree", () => {
    const summary = summarizeRecordedRun(completed);
    for (const invalid of [
      { ...summary, passedCount: 2 },
      { ...summary, failedCount: 0 },
      { ...summary, assertionCount: 1 },
      { ...summary, observation: "assertions_passed" },
      { ...summary, assertions: [...completed.result.assertions].reverse() },
      { ...summary, assertions: [{ step: 1, passed: false }, { step: 1, passed: true }] },
      { ...summary, verified: true },
    ]) expect(recordedObservationSummarySchema.safeParse(invalid).success).toBe(false);
  });

  it("supports the maximum twelve approved assertions and keeps source indexes", () => {
    const actions = Array.from({ length: 12 }, (_, step) => ({ kind: "assert_text" as const, selector: `[data-testid="value-${step}"]`, expected: String(step) }));
    const assertions = actions.map((_, step) => ({ step, passed: step !== 11 }));
    expect(summarizeRecordedRun({ ...completed, plan: { ...plan, actions }, result: { assertions } })).toMatchObject({ assertionCount: 12, passedCount: 11, failedCount: 1, assertions });
  });
});
