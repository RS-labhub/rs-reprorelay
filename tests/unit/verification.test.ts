import { describe, expect, it } from "vitest";
import { compareVerification } from "../../src/lib/domain/verification";

const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/buggy", actions: [{ kind: "click" as const, selector: '[data-testid="apply"]' }, { kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }, { kind: "assert_text" as const, selector: '[data-testid="shipping"]', expected: "$0" }] };
const sourceResult = { assertions: [{ step: 1, passed: false }, { step: 2, passed: true }] };
const passed = { assertions: [{ step: 1, passed: true }, { step: 2, passed: true }] };
const input = { sourcePlan: plan, sourceResult, plan: { ...plan, path: "/fixed" }, status: "completed" as const, result: passed, independentCompletion: true };
describe("evidence-derived assertion comparison", () => {
  it("aligns original and verification by immutable action index and expected text", () => {
    expect(compareVerification(input)).toEqual({ kind: "verified", rows: [{ step: 1, selector: '[data-testid="total"]', expected: "$78", originalPassed: false, verificationPassed: true }, { step: 2, selector: '[data-testid="shipping"]', expected: "$0", originalPassed: true, verificationPassed: true }] });
  });
  it("rejects absent independent completion, altered origin/actions/expectations and an already-passing baseline", () => {
    for (const patch of [{ independentCompletion: false }, { plan: { ...input.plan, origin: "https://other.dev" } }, { plan: { ...input.plan, actions: [...plan.actions].reverse() } }, { sourceResult: passed }]) expect(compareVerification({ ...input, ...patch })).toEqual({ kind: "unavailable", rows: [] });
  });
  it("rejects omitted, duplicated, reordered and nonboolean assertion observations", () => {
    for (const result of [{ assertions: [] }, { assertions: [{ step: 1, passed: true }] }, { assertions: [...passed.assertions].reverse() }, { assertions: [{ step: 1, passed: true }, { step: 1, passed: true }] }]) expect(compareVerification({ ...input, result }).kind).toBe("unavailable");
  });
  it("requires every assertion to pass, including assertions which originally passed", () => {
    expect(compareVerification({ ...input, result: { assertions: [{ step: 1, passed: true }, { step: 2, passed: false }] } }).kind).toBe("mismatch");
  });
  it("keeps lifecycle failure/cancellation/pending separate and does not display partial success", () => {
    for (const failureCode of ["execution_failed", "cleanup_failed", "lease_expired"] as const) {
      const data = compareVerification({ ...input, status: "failed", failureCode });
      expect(data.kind).toBe(failureCode); expect(data.rows.every((row) => row.verificationPassed === null)).toBe(true);
    }
    expect(compareVerification({ ...input, status: "cancelled" }).kind).toBe("cancelled");
    for (const status of ["awaiting_approval", "queued", "running"] as const) expect(compareVerification({ ...input, status }).kind).toBe("pending");
    expect(compareVerification({ ...input, failureCode: "cleanup_failed" }).kind).toBe("unavailable");
  });
});
