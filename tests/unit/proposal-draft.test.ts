import { describe, expect, it } from "vitest";
import { PROPOSAL_DRAFT_LIMITS, validateProposalDraft } from "../../src/lib/domain/proposal-draft";

function fixture() {
  const context = {
    teamId: "synthetic_team", reportId: "synthetic_report", runId: "synthetic_run", baseCommit: "a".repeat(40),
    evidence: { version: 1, status: "completed", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] }, result: { assertions: [{ step: 0, passed: false }] } },
    files: [{ path: "src/total.ts", text: "export const total = 58;\n" }],
  };
  const draft = {
    version: 1, teamId: context.teamId, reportId: context.reportId, runId: context.runId, baseCommit: context.baseCommit, summary: "Correct the synthetic total",
    files: [{ path: context.files[0].path, before: context.files[0].text, after: "export const total = 78;\n" }],
  };
  return { context, draft };
}

describe("inert proposal draft boundary", () => {
  it("preserves bounded literal edits and returns detached data without applying anything", () => {
    const { context, draft } = fixture();
    draft.files[0].after = "const label = '<button>Review</button>';\r\n";
    const validated = validateProposalDraft(draft, context);
    expect(validated).toEqual(draft);
    expect(validated).not.toBe(draft);
    validated.files[0].after = "changed locally";
    expect(draft.files[0].after).toContain("<button>");
    expect(context.files[0].text).toBe(draft.files[0].before);
  });

  it.each(["teamId", "reportId", "runId", "baseCommit"] as const)("rejects a different %s from the supplied context", (field) => {
    const { context, draft } = fixture();
    draft[field] = field === "baseCommit" ? "b".repeat(40) : "other_context";
    expect(() => validateProposalDraft(draft, context)).toThrow("INVALID_PROPOSAL_DRAFT");
  });

  it.each(["main", "a".repeat(39), "A".repeat(40), `${"a".repeat(40)}\n`])("rejects a noncanonical base revision", (baseCommit) => {
    const { context, draft } = fixture();
    expect(() => validateProposalDraft({ ...draft, baseCommit }, { ...context, baseCommit })).toThrow("INVALID_PROPOSAL_DRAFT");
  });

  it("rejects incomplete or inconsistent recorded evidence and unexpected authority fields", () => {
    const { context, draft } = fixture();
    for (const evidence of [null, { ...context.evidence, status: "running" }, { version: 1, status: "failed", plan: context.evidence.plan, failureCode: "execution_failed" }, { ...context.evidence, result: { assertions: [] } }, { ...context.evidence, result: { assertions: [{ step: 1, passed: true }] } }]) {
      expect(() => validateProposalDraft(draft, { ...context, evidence })).toThrow("INVALID_PROPOSAL_DRAFT");
    }
    for (const extra of [{ approved: true }, { role: "owner" }, { apply: true }, { command: "unused" }]) {
      expect(() => validateProposalDraft({ ...draft, ...extra }, context)).toThrow("INVALID_PROPOSAL_DRAFT");
      expect(() => validateProposalDraft(draft, { ...context, ...extra })).toThrow("INVALID_PROPOSAL_DRAFT");
    }
  });

  it.each([
    "../total.ts", "/src/total.ts", "src/../total.ts", "src//total.ts", "src/./total.ts", "src\\total.ts", "C:/total.ts", "//host/share.ts",
    "src/total.ts:stream", "src/%2e%2e/total.ts", "src/total.ts\n", "src/total.ts.", "src/total.ts ", "src/con.ts", "src/LPT1.ts",
    ".git/config", ".env.local", "src/.env", "node_modules/pkg/index.ts", "src/_generated/api.ts", "artifacts/run/file.ts", "src/caf\u00e9.ts",
  ])("rejects an unsafe or unsupported path even if included in supplied context: %s", (path) => {
    const { context, draft } = fixture();
    context.files[0].path = path;
    draft.files[0].path = path;
    expect(() => validateProposalDraft(draft, context)).toThrow("INVALID_PROPOSAL_DRAFT");
  });

  it("requires exact allowlisted paths and original text, without silently normalizing either", () => {
    const { context, draft } = fixture();
    for (const change of [{ path: "src/other.ts" }, { path: "SRC/total.ts" }, { before: "different base contents" }, { before: draft.files[0].before.replace(/\n/g, "\r\n") }, { mode: "100755" }, { operation: "delete" }]) {
      expect(() => validateProposalDraft({ ...draft, files: [{ ...draft.files[0], ...change }] }, context)).toThrow("INVALID_PROPOSAL_DRAFT");
    }
  });

  it("rejects duplicate paths and case aliases in either payload", () => {
    const { context, draft } = fixture();
    for (const path of [draft.files[0].path, "src/TOTAL.ts"]) {
      expect(() => validateProposalDraft({ ...draft, files: [...draft.files, { ...draft.files[0], path }] }, context)).toThrow("INVALID_PROPOSAL_DRAFT");
      expect(() => validateProposalDraft(draft, { ...context, files: [...context.files, { ...context.files[0], path }] })).toThrow("INVALID_PROPOSAL_DRAFT");
    }
  });

  it("rejects no-op changes, empty file lists, excess files, empty summaries and unknown file fields", () => {
    const { context, draft } = fixture();
    for (const value of [
      { ...draft, summary: " " }, { ...draft, summary: "x".repeat(2001) }, { ...draft, files: [] },
      { ...draft, files: [{ ...draft.files[0], after: draft.files[0].before }] },
      { ...draft, files: [{ ...draft.files[0], executable: true }] },
      { ...draft, files: Array.from({ length: PROPOSAL_DRAFT_LIMITS.files + 1 }, (_, index) => ({ ...draft.files[0], path: `src/file${index}.ts` })) },
    ]) expect(() => validateProposalDraft(value, context)).toThrow("INVALID_PROPOSAL_DRAFT");
    expect(() => validateProposalDraft(draft, { ...context, files: [] })).toThrow("INVALID_PROPOSAL_DRAFT");
  });

  it("enforces UTF-8 byte limits rather than only JavaScript string length", () => {
    const { context, draft } = fixture();
    const after = "\u00e9".repeat(PROPOSAL_DRAFT_LIMITS.fileBytes / 2);
    expect(validateProposalDraft({ ...draft, files: [{ ...draft.files[0], before: "", after }] }, { ...context, files: [{ ...context.files[0], text: "" }] }).files[0].after).toBe(after);
    expect(() => validateProposalDraft({ ...draft, files: [{ ...draft.files[0], after: `${after}a` }] }, context)).toThrow("INVALID_PROPOSAL_DRAFT");
  });

  it("enforces aggregate bytes and lines across all proposed original/replacement contents", () => {
    const { context, draft } = fixture();
    const files = Array.from({ length: 2 }, (_, index) => ({ path: `src/file${index}.ts`, before: "a".repeat(10_000), after: "b".repeat(10_000) }));
    const scope = { ...context, files: files.map(file => ({ path: file.path, text: file.before })) };
    expect(validateProposalDraft({ ...draft, files }, scope).files).toHaveLength(2);
    expect(() => validateProposalDraft({ ...draft, files: [{ ...files[0], after: `${files[0].after}a` }, files[1]] }, scope)).toThrow("INVALID_PROPOSAL_DRAFT");
    expect(() => validateProposalDraft({ ...draft, files: [{ ...draft.files[0], after: "x\n".repeat(PROPOSAL_DRAFT_LIMITS.lines) }] }, context)).toThrow("INVALID_PROPOSAL_DRAFT");
  });

  it.each(["\u0000", "\u0001", "\u007f", "\ud800"])("rejects unsupported binary/control or malformed Unicode contents", (character) => {
    const { context, draft } = fixture();
    expect(() => validateProposalDraft({ ...draft, files: [{ ...draft.files[0], after: character }] }, context)).toThrow("INVALID_PROPOSAL_DRAFT");
  });

  it("sanitizes malformed payload errors without reflecting supplied text", () => {
    const { context } = fixture();
    for (const value of [null, undefined, [], "synthetic_private_text", { summary: "synthetic_private_text" }]) {
      try { validateProposalDraft(value, context); expect.fail("Expected rejection"); }
      catch (error) { expect(error).toBeInstanceOf(Error); expect((error as Error).message).toBe("INVALID_PROPOSAL_DRAFT"); }
    }
  });
});
