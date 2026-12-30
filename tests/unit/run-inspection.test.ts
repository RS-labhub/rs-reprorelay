import { describe, expect, it } from "vitest";
import { inspectObservation } from "../../src/lib/domain/run-inspection";

const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "click" as const, selector: '[data-testid="apply"]' }, { kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }] };
describe("run observations", () => {
  it("distinguishes completed matches and mismatches with immutable zero-based action indexes", () => {
    for (const passed of [true, false]) {
      const result = { assertions: [{ step: 1, passed }] };
      expect(inspectObservation({ status: "completed", plan, result })).toEqual({ kind: passed ? "assertions_passed" : "assertion_mismatch", assertions: result.assertions });
    }
  });
  it.each([undefined, { assertions: [] }, { assertions: [{ step: 0, passed: true }] }, { assertions: [{ step: 1, passed: true }, { step: 1, passed: false }] }])("withholds absent or malformed results", (result) => {
    expect(inspectObservation({ status: "completed", plan, result })).toEqual({ kind: "unavailable", assertions: null });
  });
  it("never interprets a running record or its stale success fields as a completed observation", () => {
    expect(inspectObservation({ status: "running", plan, failureCode: "lease_expired", result: { assertions: [{ step: 1, passed: true }] } })).toEqual({ kind: "not_recorded", assertions: null });
  });
  it.each(["execution_failed", "cleanup_failed", "lease_expired", undefined])("reports failed state separately from leftover assertions: %s", (failureCode) => {
    expect(inspectObservation({ status: "failed", plan, failureCode, result: { assertions: [{ step: 1, passed: true }] } })).toEqual({ kind: failureCode ?? "unavailable", assertions: null });
  });
});
