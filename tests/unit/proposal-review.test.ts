import { describe, expect, it } from "vitest";
import { displayProposalText, proposalDiffLines, proposalSnapshotKey, validProposalText, type ProposalSnapshot } from "../../src/lib/domain/proposal-review";

const sample: ProposalSnapshot = {
  baseCommit: "a".repeat(40), summary: "Synthetic change", diff: "-old\n+new",
  reportId: "synthetic_report", reportTitle: "Synthetic report", reportDescription: "Inert context.",
  targetId: "synthetic_target", targetName: "Synthetic target", targetOrigin: "https://fixture.reprorelay.dev", targetEnabled: true,
  plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] }, result: { assertions: [{ step: 0, passed: false }] },
};
describe("bounded inert proposal presentation", () => {
  it("accepts a full immutable revision and bounded plain text, without claiming diff applicability", () => {
    expect(validProposalText(sample)).toBe(true);
    expect(validProposalText({ ...sample, diff: "Not a unified patch, just stored inert text." })).toBe(true);
    for (const patch of [{ baseCommit: "main" }, { baseCommit: "A".repeat(40) }, { summary: " " }, { summary: "x".repeat(2001) }, { diff: "" }, { diff: "x".repeat(50001) }, { diff: "x\n".repeat(1000) }]) expect(validProposalText({ ...sample, ...patch })).toBe(false);
  });
  it("preserves literal markup, whitespace and diff markers, classifying file headers before additions", () => {
    expect(proposalDiffLines("--- a/file\n+++ b/file\n@@ -1 +1 @@\n-old\n+<img src=x>\n unchanged\n")).toEqual([
      { kind: "header", text: "--- a/file" }, { kind: "header", text: "+++ b/file" }, { kind: "header", text: "@@ -1 +1 @@" }, { kind: "removed", text: "-old" }, { kind: "added", text: "+<img src=x>" }, { kind: "context", text: " unchanged" }, { kind: "context", text: "" },
    ]);
  });
  it("makes control and bidirectional characters visible instead of silently omitting them", () => {
    expect(displayProposalText("x\u202ey\u0000z\u200b\u001b")).toBe("x\\u202ey\\u0000z\\u200b\\u001b");
    expect(proposalDiffLines("+a\r\n-b\rc")).toEqual([{ kind: "added", text: "+a" }, { kind: "removed", text: "-b\\u000dc" }]);
  });
  it("compares every proposal/evidence field semantically, independent of object property insertion order", () => {
    expect(proposalSnapshotKey({ ...sample, plan: { actions: sample.plan.actions, path: "/", origin: sample.plan.origin, version: 1 } })).toBe(proposalSnapshotKey(sample));
    for (const patch of [{ baseCommit: "b".repeat(40) }, { diff: "+changed" }, { summary: "Changed" }, { reportTitle: "Changed" }, { targetEnabled: false }, { result: { assertions: [{ step: 0, passed: true }] } }]) expect(proposalSnapshotKey({ ...sample, ...patch })).not.toBe(proposalSnapshotKey(sample));
  });
  it("rejects invalid snapshot observations and overlong render payloads", () => {
    expect(() => proposalSnapshotKey({ ...sample, result: { assertions: [] } })).toThrow();
    expect(() => proposalDiffLines("x".repeat(50001))).toThrow("INVALID_PROPOSAL_RECORD");
    expect(() => proposalDiffLines("x\n".repeat(1000))).toThrow("INVALID_PROPOSAL_RECORD");
  });
});
