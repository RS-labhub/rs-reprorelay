import { describe, expect, it } from "vitest";
import { buildReviewedCapturePlan, MAX_CAPTURED_CLICKS, validateReporterCapture } from "../../src/lib/domain/reporter-capture";

function fixture() {
  const target = { origin: "https://fixture.reprorelay.dev", path: "/navigation" };
  const capture = {
    version: 1,
    kind: "reporter_steps",
    ...target,
    clicks: [
      { kind: "click", selector: '[data-testid="menu-toggle"]' },
      { kind: "click", selector: '[data-testid="settings-link"]' },
      { kind: "click", selector: '[data-testid="help-toggle"]' },
    ],
  };
  const assertion = { kind: "assert_text", selector: '[data-testid="panel-status"]', expected: "Open" };
  const review = {
    reviewedForSensitiveData: true,
    steps: [{ kind: "captured_click", index: 0 }, { kind: "captured_click", index: 2 }, assertion],
  };
  return { target, capture, assertion, review };
}

describe("reporter capture data boundary", () => {
  it("returns detached click data and normalizes an otherwise exact public origin", () => {
    const { capture, target } = fixture();
    const result = validateReporterCapture({ ...capture, origin: target.origin + "/" }, target);
    expect(result).toEqual(capture);
    result.clicks[0].selector = '[data-testid="changed"]';
    expect(capture.clicks[0].selector).toBe('[data-testid="menu-toggle"]');
  });

  it.each([
    "http://fixture.reprorelay.dev",
    "https://localhost",
    "https://127.0.0.1",
    "https://fixture.internal",
    "https://fixture.reprorelay.dev:444",
    "https://fixture.reprorelay.dev/other",
    "https://fixture.reprorelay.dev?key=synthetic",
    "https://user:synthetic@fixture.reprorelay.dev",
    "https://fixture.reprorelay.dev\n",
  ])("rejects unsafe origins even when the supplied target agrees", (origin) => {
    const { capture, target } = fixture();
    expect(() => validateReporterCapture({ ...capture, origin }, { ...target, origin })).toThrow("INVALID_REPORTER_CAPTURE");
  });

  it.each(["//other.dev", "/a?key=synthetic", "/a#private", "/%2fother", "/../", "/a\\b", "/navigation\n"])("rejects an unsafe capture path", (path) => {
    const { capture, target } = fixture();
    expect(() => validateReporterCapture({ ...capture, path }, { ...target, path })).toThrow("INVALID_REPORTER_CAPTURE");
  });

  it("binds both the origin and start path to the supplied target without exposing input", () => {
    const { capture, target } = fixture();
    for (const changed of [{ ...target, origin: "https://other.reprorelay.dev" }, { ...target, path: "/other" }]) {
      expect(() => validateReporterCapture(capture, changed)).toThrow(/^INVALID_REPORTER_CAPTURE$/);
    }
  });

  it.each([
    { cookies: "synthetic" },
    { token: "synthetic" },
    { storageState: {} },
    { video: "synthetic" },
    { role: "owner" },
    { consent: true },
    { approved: true },
    { teamId: "other" },
  ])("rejects extra data and authority claims", (extra) => {
    const { capture, target } = fixture();
    expect(() => validateReporterCapture({ ...capture, ...extra }, target)).toThrow(/^INVALID_REPORTER_CAPTURE$/);
    expect(() => validateReporterCapture(capture, { ...target, ...extra })).toThrow(/^INVALID_REPORTER_CAPTURE$/);
  });

  it.each([
    { kind: "fill", selector: '[data-testid="field"]', value: "synthetic" },
    { kind: "click", selector: '[data-testid="field"]', value: "synthetic" },
    { kind: "click", selector: '[data-testid="field"]', text: "synthetic" },
    { kind: "click", selector: '[data-testid="field"]', url: "https://other.dev" },
    { kind: "click", selector: "button" },
    { kind: "click", selector: '[data-testid="ok"] button' },
    { kind: "click", selector: '[data-testid="menu-toggle"]\n' },
    { kind: "click", selector: '[data-testid="a@example.com"]' },
    { kind: "assert_text", selector: '[data-testid="field"]', expected: "synthetic page text" },
    { kind: "navigate", path: "/other" },
  ])("accepts only bounded click selectors from the capture source", (step) => {
    const { capture, target } = fixture();
    expect(() => validateReporterCapture({ ...capture, clicks: [step] }, target)).toThrow(/^INVALID_REPORTER_CAPTURE$/);
  });

  it("requires a recognized version and kind, nonempty capture, and room for an expectation", () => {
    const { capture, target } = fixture();
    for (const changed of [
      { ...capture, version: 2 },
      { ...capture, kind: "replay_video" },
      { ...capture, clicks: [] },
      { ...capture, clicks: Array.from({ length: MAX_CAPTURED_CLICKS + 1 }, () => capture.clicks[0]) },
    ]) expect(() => validateReporterCapture(changed, target)).toThrow("INVALID_REPORTER_CAPTURE");
    expect(validateReporterCapture({ ...capture, clicks: Array.from({ length: MAX_CAPTURED_CLICKS }, () => capture.clicks[0]) }, target).clicks).toHaveLength(MAX_CAPTURED_CLICKS);
  });

  it.each([null, undefined, [], "synthetic", 1])("sanitizes malformed capture input", (input) => {
    const { target } = fixture();
    expect(() => validateReporterCapture(input, target)).toThrow(/^INVALID_REPORTER_CAPTURE$/);
  });
});

describe("inert reviewed capture plans", () => {
  it("removes omitted clicks, preserves source order and adds explicit expectations", () => {
    const { capture, target, review, assertion } = fixture();
    const result = buildReviewedCapturePlan(capture, target, review);
    expect(result).toEqual({ version: 1, ...target, actions: [capture.clicks[0], capture.clicks[2], assertion] });
    expect(capture.clicks).toHaveLength(3);
    result.actions[0].selector = '[data-testid="changed"]';
    if (result.actions[2].kind === "assert_text") result.actions[2].expected = "changed";
    expect(capture.clicks[0].selector).toBe('[data-testid="menu-toggle"]');
    expect(assertion.expected).toBe("Open");
  });

  it("supports assertions before and between retained clicks without reading page text", () => {
    const { capture, target, assertion } = fixture();
    const result = buildReviewedCapturePlan(capture, target, {
      reviewedForSensitiveData: true,
      steps: [assertion, { kind: "captured_click", index: 0 }, assertion, { kind: "captured_click", index: 2 }],
    });
    expect(result.actions.map((step) => step.kind)).toEqual(["assert_text", "click", "assert_text", "click"]);
  });

  it("allows removal of every captured click when only a manually authored check is retained", () => {
    const { capture, target, assertion } = fixture();
    expect(buildReviewedCapturePlan(capture, target, { reviewedForSensitiveData: true, steps: [assertion] }).actions).toEqual([assertion]);
  });

  it.each([undefined, false, "true", 1])("requires explicit reporter review", (reviewedForSensitiveData) => {
    const { capture, target, review } = fixture();
    expect(() => buildReviewedCapturePlan(capture, target, { ...review, reviewedForSensitiveData })).toThrow(/^INVALID_CAPTURE_REVIEW$/);
  });

  it.each([[0, 0], [2, 0], [3], [-1], [0.5], [11]].map((indexes) => ({ indexes })))("rejects duplicate, reordered or invalid source references", ({ indexes }) => {
    const { capture, target, assertion } = fixture();
    expect(() => buildReviewedCapturePlan(capture, target, {
      reviewedForSensitiveData: true,
      steps: [...indexes.map((index) => ({ kind: "captured_click", index })), assertion],
    })).toThrow(/^INVALID_CAPTURE_REVIEW$/);
  });

  it("requires at least one expectation and at most twelve total actions", () => {
    const { capture, target, assertion } = fixture();
    for (const steps of [[], [{ kind: "captured_click", index: 0 }], Array.from({ length: 13 }, () => assertion)]) {
      expect(() => buildReviewedCapturePlan(capture, target, { reviewedForSensitiveData: true, steps })).toThrow("INVALID_CAPTURE_REVIEW");
    }
    expect(buildReviewedCapturePlan(capture, target, { reviewedForSensitiveData: true, steps: Array.from({ length: 12 }, () => assertion) }).actions).toHaveLength(12);
  });

  it("rejects forged clicks, invalid expectations and additional review fields", () => {
    const { capture, target, review, assertion } = fixture();
    for (const steps of [
      [capture.clicks[0], assertion],
      [{ kind: "captured_click", index: 0, selector: '[data-testid="other"]' }, assertion],
      [{ ...assertion, expected: "" }],
      [{ ...assertion, expected: "x".repeat(301) }],
      [{ ...assertion, selector: "body" }],
      [{ ...assertion, selector: '[data-testid="panel-status"]\n' }],
      [{ ...assertion, observedText: "synthetic" }],
    ]) expect(() => buildReviewedCapturePlan(capture, target, { ...review, steps })).toThrow(/^INVALID_CAPTURE_REVIEW$/);
    expect(() => buildReviewedCapturePlan(capture, target, { ...review, approvedBy: "other" })).toThrow(/^INVALID_CAPTURE_REVIEW$/);
  });

  it("revalidates the capture and target even when review looks valid", () => {
    const { capture, target, review } = fixture();
    expect(() => buildReviewedCapturePlan({ ...capture, path: "/other" }, target, review)).toThrow("INVALID_REPORTER_CAPTURE");
  });
});
