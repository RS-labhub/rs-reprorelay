import { describe, expect, it } from "vitest";
import { buildPlan, publicOrigin, safePath, validateResult, type ReproductionPlan } from "../../src/lib/domain/plan";
import { can } from "../../src/lib/domain/permissions";
import { requestAllowed } from "../../src/lib/integrations/network-policy";

const plan: ReproductionPlan = { version: 1, origin: "https://checkout.reprorelay.dev", path: "/buggy", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] };

describe("bounded browser plans", () => {
  it("accepts an explicit immutable plan", () => expect(buildPlan(plan)).toEqual(plan));
  it.each(["http://checkout.reprorelay.dev", "https://127.0.0.1", "https://2130706433", "https://[::1]", "https://localhost", "https://a.internal", "https://a.local", "https://x.reprorelay.dev:444", "https://user:pass@reprorelay.dev", "https://reprorelay.dev/path", "https://reprorelay.dev?secret=1"])("rejects unsafe origin %s", (value) => {
    expect(() => publicOrigin(value)).toThrow();
  });
  it.each(["//evil.dev", "/%2f%2fevil.dev", "/../", "/a?token=1", "/a#b", "/a\\b"])("rejects unsafe path %s", (path) => expect(() => safePath(path)).toThrow());
  it("rejects arbitrary CSS and plans without assertions", () => {
    expect(() => buildPlan({ ...plan, actions: [{ kind: "click", selector: "body" }] })).toThrow();
    expect(() => buildPlan({ ...plan, actions: [{ kind: "click", selector: '[data-testid="buy"]' }] })).toThrow();
  });
  it("requires the exact assertion sequence and accepts a real mismatch", () => {
    expect(validateResult(plan, { assertions: [{ step: 0, passed: false }] }).assertions[0].passed).toBe(false);
    expect(() => validateResult(plan, { assertions: [{ step: 1, passed: true }] })).toThrow();
    expect(() => validateResult(plan, { assertions: [] })).toThrow();
  });
  it("blocks cross-origin and mutating transport even on approved origins", () => {
    expect(requestAllowed(`${plan.origin}/asset.js`, "GET", plan.origin)).toBe(true);
    expect(requestAllowed("https://evil.dev/a", "GET", plan.origin)).toBe(false);
    expect(requestAllowed(plan.origin, "POST", plan.origin)).toBe(false);
    expect(requestAllowed("file:///etc/passwd", "GET", plan.origin)).toBe(false);
  });
});

it("grants roles explicitly instead of trusting an ordinal", () => {
  expect(can("viewer", "report:write")).toBe(false);
  expect(can("developer", "run:execute")).toBe(true);
  expect(can("developer", "run:approve")).toBe(false);
  expect(can("admin", "member:manage")).toBe(false);
  expect(can("owner", "member:manage")).toBe(true);
});
