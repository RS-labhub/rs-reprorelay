/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";
import type { FunctionArgs } from "convex/server";

const modules = import.meta.glob("../../convex/**/*.ts");
const actions = [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }];
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const admin = t.withIdentity({ subject: "user_admin" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic proposal team" });
  for (const [subject, role] of [["user_admin", "admin"], ["user_developer", "developer"], ["user_viewer", "viewer"]] as const) await owner.mutation(api.teams.setMember, { teamId, subject, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic discount report", description: "A synthetic assertion mismatch, not a real run." });
  const runId = await developer.mutation(api.runs.request, { reportId, path: "/checkout", actions });
  await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "completed", completedAt: Date.now(), result: { assertions: [{ step: 0, passed: false }] } }); });
  const proposalId = await developer.mutation(api.proposals.create, { runId, baseCommit: "a".repeat(40), summary: "Apply one discount", diff: "--- a/src/total.ts\n+++ b/src/total.ts\n@@ -1 +1 @@\n-quantity * 20\n+20\n" });
  const inspect = () => admin.query(api.proposals.inspect, { teamId, runId, proposalId });
  return { t, owner, admin, developer, viewer, outsider, teamId, targetId, reportId, runId, proposalId, inspect };
}
afterEach(() => vi.restoreAllMocks());

describe("inert proposal review authorization", () => {
  it("denies anonymous/nonmember run lists, detail and decisions despite forged role claims", async () => {
    const { t, outsider, teamId, runId, proposalId, inspect } = await setup();
    const snapshot = (await inspect()).snapshot!;
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.proposals.forRun, { teamId, runId })).rejects.toThrow(code);
      await expect(client.query(api.proposals.inspect, { teamId, runId, proposalId })).rejects.toThrow(code);
      await expect(client.mutation(api.proposals.review, { teamId, runId, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot: snapshot })).rejects.toThrow(code);
    }
  });
  it("rejects foreign run/proposal substitutions even for an owner of another team", async () => {
    const { owner, outsider, teamId, runId, proposalId, inspect } = await setup();
    const otherTeam = await outsider.mutation(api.teams.create, { name: "Other proposal team" });
    const snapshot = (await inspect()).snapshot!;
    await expect(outsider.query(api.proposals.forRun, { teamId: otherTeam, runId })).rejects.toThrow("NOT_FOUND");
    await expect(outsider.query(api.proposals.inspect, { teamId: otherTeam, runId, proposalId })).rejects.toThrow("NOT_FOUND");
    await expect(outsider.mutation(api.proposals.review, { teamId: otherTeam, runId, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot: snapshot })).rejects.toThrow("NOT_FOUND");
    const otherTarget = await owner.mutation(api.targets.register, { teamId, name: "Other target", origin: "https://other.reprorelay.dev", authorizedToTest: true });
    const otherReport = await owner.mutation(api.reports.create, { teamId, targetId: otherTarget, title: "Other report", description: "Not the proposal's run." });
    const otherRun = await owner.mutation(api.runs.request, { reportId: otherReport, path: "/", actions });
    await expect(owner.query(api.proposals.inspect, { teamId, runId: otherRun, proposalId })).rejects.toThrow("NOT_FOUND");
  });
  it("lets all members read but denies developer/viewer decisions and owner self-review", async () => {
    const { owner, admin, developer, viewer, teamId, runId, proposalId, inspect } = await setup();
    for (const client of [developer, viewer, owner]) {
      expect((await client.query(api.proposals.forRun, { teamId, runId })).entries[0].proposalId).toBe(proposalId);
      expect((await client.query(api.proposals.inspect, { teamId, runId, proposalId })).snapshot?.baseCommit).toBe("a".repeat(40));
    }
    const snapshot = (await inspect()).snapshot!;
    for (const client of [developer, viewer]) await expect(client.mutation(api.proposals.review, { teamId, runId, proposalId, decision: "rejected", reviewedAsInert: true, expectedSnapshot: snapshot })).rejects.toThrow("FORBIDDEN");
    const ownId = await owner.mutation(api.proposals.create, { runId, baseCommit: "b".repeat(40), summary: "Own proposal", diff: "-old\n+new" });
    const own = await owner.query(api.proposals.inspect, { teamId, runId, proposalId: ownId });
    expect(own.proposal.reviewBlock).toBe("self");
    await expect(owner.mutation(api.proposals.review, { teamId, runId, proposalId: ownId, decision: "accepted", reviewedAsInert: true, expectedSnapshot: own.snapshot! })).rejects.toThrow("INDEPENDENT_REVIEW_REQUIRED");
    expect((await admin.query(api.proposals.inspect, { teamId, runId, proposalId })).proposal.canReview).toBe(true);
  });
  it("requires explicit inert attestation and denies changed proposal or evidence snapshots", async () => {
    const { t, admin, teamId, runId, proposalId, targetId, inspect } = await setup();
    const snapshot = (await inspect()).snapshot!;
    const args = { teamId, runId, proposalId, decision: "accepted" as const, reviewedAsInert: true, expectedSnapshot: snapshot };
    await expect(admin.mutation(api.proposals.review, { ...args, reviewedAsInert: false })).rejects.toThrow("EXPLICIT_PROPOSAL_REVIEW_REQUIRED");
    await t.run(async (ctx) => { await ctx.db.patch("patchProposals", proposalId, { diff: "-old\n+changed" }); });
    await expect(admin.mutation(api.proposals.review, args)).rejects.toThrow("PROPOSAL_CHANGED");
    const next = (await inspect()).snapshot!;
    await t.run(async (ctx) => { await ctx.db.patch("targets", targetId, { enabled: false }); });
    await expect(admin.mutation(api.proposals.review, { ...args, expectedSnapshot: next })).rejects.toThrow("PROPOSAL_CHANGED");
  });
  it("rechecks removed or demoted reviewers and their read access", async () => {
    const { owner, admin, teamId, runId, proposalId, inspect } = await setup();
    const snapshot = (await inspect()).snapshot!;
    const args = { teamId, runId, proposalId, decision: "accepted" as const, reviewedAsInert: true, expectedSnapshot: snapshot };
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_admin", role: "viewer" });
    expect((await inspect()).proposal.canReview).toBe(false);
    await expect(admin.mutation(api.proposals.review, args)).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_admin" });
    await expect(inspect()).rejects.toThrow("FORBIDDEN");
    await expect(admin.query(api.proposals.forRun, { teamId, runId })).rejects.toThrow("FORBIDDEN");
  });
  it("rejects the old snapshot-free mutation shape rather than retaining a review bypass", async () => {
    const { admin, proposalId, inspect } = await setup();
    const legacy = { proposalId, decision: "accepted" } as unknown as FunctionArgs<typeof api.proposals.review>;
    await expect(admin.mutation(api.proposals.review, legacy)).rejects.toThrow();
    expect((await inspect()).proposal.status).toBe("pending_review");
  });
});

describe("inert proposal context and atomic decisions", () => {
  it("accepts or rejects independently with an atomic audit but never modifies runs/files or invents application", async () => {
    for (const decision of ["accepted", "rejected"] as const) {
      const { t, admin, teamId, runId, proposalId, inspect } = await setup();
      const snapshot = (await inspect()).snapshot!;
      const before = await t.run(async (ctx) => ctx.db.get("runs", runId));
      await admin.mutation(api.proposals.review, { teamId, runId, proposalId, decision, reviewedAsInert: true, expectedSnapshot: snapshot });
      const detail = await inspect();
      expect(detail.proposal).toMatchObject({ status: decision, canReview: false, reviewedBy: "user_admin", applicationState: "not_applied_by_app" });
      expect(await t.run(async (ctx) => ctx.db.get("runs", runId))).toEqual(before);
      const events = await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team_entity_at", (q) => q.eq("teamId", teamId).eq("entityId", proposalId)).collect());
      expect(events.map((event) => event.kind)).toEqual(["proposal.created", `proposal.${decision}`]);
      await expect(admin.mutation(api.proposals.review, { teamId, runId, proposalId, decision, reviewedAsInert: true, expectedSnapshot: snapshot })).rejects.toThrow("INVALID_STATE");
    }
  });
  it("hides foreign report/target context and refuses both decision paths", async () => {
    const { t, admin, outsider, teamId, runId, proposalId, reportId, inspect } = await setup();
    const snapshot = (await inspect()).snapshot!;
    const foreign = await outsider.mutation(api.teams.create, { name: "Foreign report team" });
    await t.run(async (ctx) => { await ctx.db.patch("reports", reportId, { teamId: foreign, title: "FOREIGN_REPORT_SECRET" }); });
    for (const operation of [() => inspect(), () => admin.query(api.proposals.forRun, { teamId, runId })]) await expect(operation()).rejects.toThrow("INVALID_PROPOSAL_CONTEXT");
    for (const decision of ["accepted", "rejected"] as const) await expect(admin.mutation(api.proposals.review, { teamId, runId, proposalId, decision, reviewedAsInert: true, expectedSnapshot: snapshot })).rejects.toThrow("INVALID_PROPOSAL_CONTEXT");
  });
  it("withholds invalid base revisions, oversized text and review history instead of advertising review", async () => {
    const { t, teamId, runId, proposalId, inspect, admin } = await setup();
    const original = await t.run(async (ctx) => { const { _id, _creationTime, ...stored } = (await ctx.db.get("patchProposals", proposalId))!; void _id; void _creationTime; return stored; });
    for (const patch of [{ baseCommit: "main" }, { diff: "x".repeat(50001) }, { diff: "x\n".repeat(1001) }, { summary: " " }, { status: "accepted" as const, reviewedBy: undefined, reviewedAt: undefined }]) {
      await t.run(async (ctx) => { await ctx.db.replace("patchProposals", proposalId, { ...original!, ...patch }); });
      const detail = await inspect();
      expect(detail.snapshot).toBeNull();
      expect(detail.proposal).toMatchObject({ canReview: false, reviewBlock: "invalid_record", summary: null, baseCommit: null });
      const list = await admin.query(api.proposals.forRun, { teamId, runId });
      expect(list.entries[0].summary).toBeNull();
    }
  });
  it("requires completed, validated assertion observations but allows disabled historical targets", async () => {
    const { t, owner, admin, teamId, runId, proposalId, targetId, inspect } = await setup();
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    const detail = await inspect();
    expect(detail.snapshot?.targetEnabled).toBe(false);
    for (const patch of [{ status: "failed" as const }, { status: "completed" as const, result: { assertions: [] } }]) {
      await t.run(async (ctx) => { await ctx.db.patch("runs", runId, patch); });
      await expect(admin.query(api.proposals.forRun, { teamId, runId })).rejects.toThrow("INVALID_PROPOSAL_CONTEXT");
      await expect(admin.mutation(api.proposals.review, { teamId, runId, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot: detail.snapshot! })).rejects.toThrow("INVALID_PROPOSAL_CONTEXT");
    }
  });
  it("bounds newest run-scoped windows independently from other runs and teams", async () => {
    const { t, admin, teamId, runId, proposalId } = await setup();
    await t.run(async (ctx) => {
      const { _id, _creationTime, ...original } = (await ctx.db.get("patchProposals", proposalId))!;
      void _id; void _creationTime;
      for (let i = 0; i < 52; i++) await ctx.db.insert("patchProposals", { ...original, summary: `Synthetic proposal ${i}` });
    });
    const list = await admin.query(api.proposals.forRun, { teamId, runId });
    expect(list.entries).toHaveLength(50); expect(list.hasMore).toBe(true);
    expect(JSON.stringify(list)).not.toContain("@@ -1");
    expect(list.entries.every((entry) => entry.runId === runId && entry.teamId === teamId)).toBe(true);
    expect((await admin.query(api.proposals.inspect, { teamId, runId, proposalId })).snapshot).not.toBeNull();
  });
  it("allows only one of racing independent decisions and rolls back if audit persistence fails", async () => {
    const { t, owner, admin, teamId, runId, proposalId, inspect } = await setup();
    const snapshot = (await inspect()).snapshot!;
    const args = { teamId, runId, proposalId, reviewedAsInert: true, expectedSnapshot: snapshot };
    const spy = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(admin.mutation(api.proposals.review, { ...args, decision: "accepted" })).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    spy.mockRestore();
    expect((await inspect()).proposal.status).toBe("pending_review");
    const results = await Promise.allSettled([admin.mutation(api.proposals.review, { ...args, decision: "accepted" }), owner.mutation(api.proposals.review, { ...args, decision: "rejected" })]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect((await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team_entity_at", (q) => q.eq("teamId", teamId).eq("entityId", proposalId)).collect())).filter((event) => event.kind !== "proposal.created")).toHaveLength(1);
  });
  it("rejects valid-but-changed assertion outcomes and report text from an older review snapshot", async () => {
    const { t, admin, teamId, runId, proposalId, reportId, inspect } = await setup();
    const original = (await inspect()).snapshot!;
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { result: { assertions: [{ step: 0, passed: true }] } }); });
    const args = { teamId, runId, proposalId, decision: "rejected" as const, reviewedAsInert: true, expectedSnapshot: original };
    await expect(admin.mutation(api.proposals.review, args)).rejects.toThrow("PROPOSAL_CHANGED");
    const next = (await inspect()).snapshot!;
    await t.run(async (ctx) => { await ctx.db.patch("reports", reportId, { description: "Changed recorded report context." }); });
    await expect(admin.mutation(api.proposals.review, { ...args, expectedSnapshot: next })).rejects.toThrow("PROPOSAL_CHANGED");
  });
  it("list/detail reads append no events or changes and a declined attestation preserves the pending state", async () => {
    const { t, admin, viewer, teamId, runId, proposalId, inspect } = await setup();
    const before = await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect());
    const snapshot = (await inspect()).snapshot!;
    await viewer.query(api.proposals.forRun, { teamId, runId });
    await viewer.query(api.proposals.inspect, { teamId, runId, proposalId });
    await expect(admin.mutation(api.proposals.review, { teamId, runId, proposalId, decision: "rejected", reviewedAsInert: false, expectedSnapshot: snapshot })).rejects.toThrow("EXPLICIT_PROPOSAL_REVIEW_REQUIRED");
    expect(await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect())).toEqual(before);
    expect((await inspect()).proposal.status).toBe("pending_review");
  });
  it("binds proposal and run IDs within the same team before reading joined evidence", async () => {
    const { t, owner, admin, teamId, runId, reportId, proposalId, inspect } = await setup();
    const snapshot = (await inspect()).snapshot!;
    const otherRun = await owner.mutation(api.runs.request, { reportId, path: "/another", actions });
    await t.run(async (ctx) => { await ctx.db.patch("runs", otherRun, { status: "completed", result: { assertions: [{ step: 0, passed: true }] } }); });
    await expect(admin.mutation(api.proposals.review, { teamId, runId: otherRun, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot: snapshot })).rejects.toThrow("NOT_FOUND");
    expect((await admin.query(api.proposals.forRun, { teamId, runId: otherRun })).entries).toEqual([]);
    expect((await admin.query(api.proposals.forRun, { teamId, runId })).entries[0].proposalId).toBe(proposalId);
  });
});
