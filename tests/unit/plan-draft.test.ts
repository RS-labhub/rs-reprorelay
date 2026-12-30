import { describe, expect, it } from "vitest";
import { validatePlanDraft, type PlanDraft } from "../../src/lib/domain/plan-draft";
import { reportDraftSchema } from "../../src/lib/domain/report-draft";

const origin = "https://fixture.reprorelay.dev";
const valid = (): PlanDraft => ({ path: "/checkout", actions: [{ id: "a", kind: "click", testId: "discount", expected: "" }, { id: "b", kind: "assert_text", testId: "total", expected: " $78 " }] });

describe("bounded plan editor draft validation", () => {
  it("builds the exact canonical plan without changing assertion whitespace or action order", () => {
    expect(validatePlanDraft(origin, valid())).toEqual({ ok: true, plan: { version: 1, origin, path: "/checkout", actions: [{ kind: "click", selector: '[data-testid="discount"]' }, { kind: "assert_text", selector: '[data-testid="total"]', expected: " $78 " }] } });
  });
  it("rejects unsupported paths and origins with fixed actionable messages", () => {
    for (const path of ["https://elsewhere.reprorelay.dev", "//elsewhere", "/?q=1", "/#fragment", "/%2f", "/" + "x".repeat(300)]) {
      const result = validatePlanDraft(origin, { ...valid(), path });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.path).toContain("relative pathname");
    }
    expect(validatePlanDraft("http://127.0.0.1", valid()).ok).toBe(false);
  });
  it("binds field errors to stable row IDs and rejects arbitrary selectors and missing/long expectations", () => {
    for (const testId of ["", "body > a", 'x"]', "x".repeat(65)]) {
      const draft = valid(); draft.actions[0].testId = testId;
      const result = validatePlanDraft(origin, draft);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.fields.a.testId).toContain("test ID");
    }
    for (const expected of ["", "x".repeat(301)]) {
      const draft = valid(); draft.actions[1].expected = expected;
      const result = validatePlanDraft(origin, draft);
      if (result.ok) throw new Error("Expected invalid assertion");
      expect(result.errors.fields.b.expected).toContain("1 to 300");
    }
  });
  it("requires 1 to 12 actions and at least one assertion", () => {
    for (const actions of [[], Array.from({ length: 13 }, (_, i) => ({ ...valid().actions[1], id: `${i}` })), [valid().actions[0]]]) {
      const result = validatePlanDraft(origin, { path: "/", actions });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.actions).toBeTruthy();
    }
  });
  it("returns a snapshot independent of later editor mutations", () => {
    const draft = valid();
    const result = validatePlanDraft(origin, draft);
    draft.actions[1].expected = "Later edit";
    draft.actions.reverse();
    if (!result.ok) throw new Error("Expected valid plan");
    expect(result.plan.actions[1]).toMatchObject({ expected: " $78 " });
  });
});

describe("report draft limits", () => {
  it("trims report prose but requires explicit target selection", () => {
    expect(reportDraftSchema.parse({ targetId: "selected", title: "  Bug  ", description: "  Expected and observed  " })).toEqual({ targetId: "selected", title: "Bug", description: "Expected and observed" });
    for (const input of [{ targetId: "", title: "Bug", description: "Description" }, { targetId: "selected", title: " ", description: "Description" }, { targetId: "selected", title: "x".repeat(161), description: "Description" }, { targetId: "selected", title: "Bug", description: "x".repeat(4001) }]) expect(reportDraftSchema.safeParse(input).success).toBe(false);
  });
});
