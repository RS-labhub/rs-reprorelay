/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
async function setup() {
  const t = convexTest(schema, modules), owner = t.withIdentity({ subject: "user_owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Empty deletion fixture" });
  const args = { teamId, expectedTeamName: "Empty deletion fixture", typedTeamName: "Empty deletion fixture", deletionReviewed: true };
  return { t, owner, teamId, args };
}

describe("strict empty-team deletion", () => {
  it("denies anonymous, forged-owner and foreign-team requests before disclosing context", async () => {
    const { t, args, teamId } = await setup();
    for (const caller of [t, t.withIdentity({ subject: "user_outsider", role: "owner" })]) {
      await expect(caller.query(api.teams.deletionContext, { teamId })).rejects.toThrow();
      await expect(caller.mutation(api.teams.deleteEmpty, args)).rejects.toThrow();
      await expect(caller.query(api.teams.deletionAudit, { teamId })).rejects.toThrow();
    }
    const outsider = t.withIdentity({ subject: "user_outsider" });
    await outsider.mutation(api.teams.create, { name: "Unrelated owned team" });
    await expect(outsider.mutation(api.teams.deleteEmpty, args)).rejects.toThrow("FORBIDDEN");
  });
  it.each(["viewer", "developer", "admin"] as const)("denies %s even with an owner identity claim", async role => {
    const { t, owner, args, teamId } = await setup();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_member", role });
    const member = t.withIdentity({ subject: "user_member", role: "owner" });
    await expect(member.query(api.teams.deletionContext, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(member.mutation(api.teams.deleteEmpty, args)).rejects.toThrow("FORBIDDEN");
  });
  it("requires explicit review, exact displayed and typed names and rejects actor overrides", async () => {
    const { owner, args } = await setup();
    await expect(owner.mutation(api.teams.deleteEmpty, { ...args, deletionReviewed: false })).rejects.toThrow("DELETION_REVIEW_REQUIRED");
    await expect(owner.mutation(api.teams.deleteEmpty, { ...args, expectedTeamName: "Renamed" })).rejects.toThrow("TEAM_CHANGED");
    for (const typedTeamName of ["", "empty deletion fixture", " Empty deletion fixture "]) await expect(owner.mutation(api.teams.deleteEmpty, { ...args, typedTeamName })).rejects.toThrow("DELETION_NAME_REQUIRED");
    // @ts-expect-error A deletion caller cannot supply an acting owner.
    await expect(owner.mutation(api.teams.deleteEmpty, { ...args, subject: "user_other" })).rejects.toThrow();
    expect(await owner.query(api.teams.mine, {})).toHaveLength(1);
  });
  it("blocks every other membership, including another owner, without silently removing anyone", async () => {
    for (const role of ["viewer", "owner"] as const) {
      const { owner, args, teamId } = await setup();
      await owner.mutation(api.teams.setMember, { teamId, subject: "user_member", role });
      expect(await owner.query(api.teams.deletionContext, { teamId })).toMatchObject({ canDelete: false, blockers: ["members"] });
      await expect(owner.mutation(api.teams.deleteEmpty, args)).rejects.toThrow("TEAM_NOT_EMPTY");
      expect(await owner.query(api.teams.members, { teamId })).toHaveLength(2);
    }
  });
  it.each(["targets", "reports", "runs", "evidence", "proposals", "invitations"] as const)("blocks retained %s, including orphaned child references", async kind => {
    const { t, owner, args, teamId } = await setup();
    const unrelated = await owner.mutation(api.teams.create, { name: "Unrelated fixture context" });
    const targetId = await owner.mutation(api.targets.register, { teamId: unrelated, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
    const reportId = await owner.mutation(api.reports.create, { teamId: unrelated, targetId, title: "Synthetic report", description: "In-memory blockers, not execution evidence." });
    const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "Synthetic" }] };
    const runId = await owner.mutation(api.runs.request, { reportId, path: plan.path, actions: plan.actions });
    await t.run(async ctx => {
      if (kind === "targets") await ctx.db.insert("targets", { teamId, name: "Disabled retained target", origin: plan.origin, enabled: false, createdBy: "user_owner" });
      if (kind === "reports") await ctx.db.insert("reports", { teamId, targetId, title: "Retained report", description: "Synthetic foreign child context", createdBy: "user_owner" });
      if (kind === "runs") await ctx.db.insert("runs", { teamId, reportId, targetId, status: "cancelled", plan, requestedBy: "user_owner" });
      if (kind === "evidence") await ctx.db.insert("evidence", { teamId, runId, uploadedBy: "user_owner", source: "manual", state: "deleted" });
      if (kind === "proposals") await ctx.db.insert("patchProposals", { teamId, runId, proposedBy: "user_owner", baseCommit: "a".repeat(40), summary: "Retained inert record", diff: "Synthetic", status: "rejected" });
      if (kind === "invitations") await ctx.db.insert("invitations", { teamId, tokenHash: "b".repeat(64), role: "viewer", issuedBy: "user_owner", expiresAt: 1, state: "revoked", closedAt: 1 });
    });
    expect(await owner.query(api.teams.deletionContext, { teamId })).toMatchObject({ canDelete: false, blockers: [kind] });
    const before = await t.run(ctx => ctx.db.get("teams", teamId));
    await expect(owner.mutation(api.teams.deleteEmpty, args)).rejects.toThrow("TEAM_NOT_EMPTY");
    expect(await t.run(ctx => ctx.db.get("teams", teamId))).toEqual(before);
  });
  it("retains team identity, owner audit membership and history but denies every ordinary team operation", async () => {
    const { t, owner, args, teamId } = await setup();
    const before = await owner.query(api.teams.events, { teamId });
    expect(await owner.query(api.teams.deletionContext, { teamId })).toMatchObject({ canDelete: true, blockers: [] });
    await owner.mutation(api.teams.deleteEmpty, args);
    expect(await owner.query(api.teams.mine, {})).toEqual([]);
    const tombstone = await t.run(ctx => ctx.db.get("teams", teamId));
    expect(tombstone).toMatchObject({ name: args.expectedTeamName, deletion: { by: "user_owner", at: expect.any(Number) } });
    const retained = await owner.query(api.teams.deleted, {});
    expect(retained).toMatchObject({ hasMore: false, entries: [{ teamId, teamName: args.expectedTeamName }] });
    const receipt = await owner.query(api.teams.deletionAudit, { teamId });
    expect(receipt.events).toEqual(expect.arrayContaining(before));
    expect(receipt.events.filter(event => event.kind === "team.deleted_empty")).toMatchObject([{ teamId, actor: "user_owner", entityId: teamId }]);
    const denied = await Promise.allSettled([
      owner.query(api.teams.members, { teamId }), owner.query(api.teams.events, { teamId }), owner.query(api.targets.list, { teamId }), owner.query(api.reports.list, { teamId }), owner.query(api.invitations.list, { teamId }),
      owner.mutation(api.teams.setMember, { teamId, subject: "user_new", role: "owner" }), owner.mutation(api.teams.removeMember, { teamId, subject: "user_owner" }), owner.mutation(api.teams.leave, { teamId, expectedTeamName: args.expectedTeamName, leaveReviewed: true }),
      owner.mutation(api.targets.register, { teamId, name: "Denied", origin: "https://fixture.reprorelay.invalid", authorizedToTest: true }), owner.mutation(api.teams.deleteEmpty, args),
    ]);
    for (const result of denied) { expect(result.status).toBe("rejected"); if (result.status === "rejected") expect(String(result.reason)).toContain("TEAM_DELETED"); }
    const outsider = t.withIdentity({ subject: "user_outsider" });
    expect(await outsider.query(api.teams.deleted, {})).toEqual({ entries: [], hasMore: false });
    await expect(outsider.query(api.teams.deletionAudit, { teamId })).rejects.toThrow("FORBIDDEN");
  });
  it("does not let retained audit memberships consume active team slots or hide active teams", async () => {
    const { t, owner } = await setup();
    await t.run(async ctx => {
      for (let i = 0; i < 22; i++) {
        const teamId = await ctx.db.insert("teams", { name: `Synthetic deleted ${i}`, createdBy: "user_owner", deletion: { by: "user_owner", at: i } });
        await ctx.db.insert("memberships", { teamId, subject: "user_owner", role: "owner", retainedForDeletion: true });
      }
    });
    await owner.mutation(api.teams.create, { name: "New active team" });
    expect(await owner.query(api.teams.mine, {})).toHaveLength(2);
    const deleted = await owner.query(api.teams.deleted, {});
    expect(deleted.entries).toHaveLength(20);
    expect(deleted.hasMore).toBe(true);
  });
  it("rolls the tombstone, retained membership and audit back together on audit failure", async () => {
    const { t, owner, args, teamId } = await setup();
    const spy = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    try { await expect(owner.mutation(api.teams.deleteEmpty, args)).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE"); }
    finally { spy.mockRestore(); }
    expect(await owner.query(api.teams.mine, {})).toHaveLength(1);
    expect((await t.run(ctx => ctx.db.get("teams", teamId)))?.deletion).toBeUndefined();
    expect((await owner.query(api.teams.events, { teamId })).filter(event => event.kind === "team.deleted_empty")).toEqual([]);
  });
  it("rechecks lost owner authority and protects retained audit reads after membership removal", async () => {
    const { t, owner, args, teamId } = await setup();
    await owner.query(api.teams.deletionContext, { teamId });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
    await t.withIdentity({ subject: "user_second" }).mutation(api.teams.setMember, { teamId, subject: "user_owner", role: "viewer" });
    await expect(owner.mutation(api.teams.deleteEmpty, args)).rejects.toThrow("FORBIDDEN");
    const separate = await setup();
    await separate.owner.mutation(api.teams.deleteEmpty, separate.args);
    await separate.t.run(async ctx => {
      const membership = await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", separate.teamId).eq("subject", "user_owner")).unique();
      if (membership) await ctx.db.delete("memberships", membership._id);
    });
    await expect(separate.owner.query(api.teams.deletionAudit, { teamId: separate.teamId })).rejects.toThrow("FORBIDDEN");
    expect(await separate.owner.query(api.teams.deleted, {})).toEqual({ entries: [], hasMore: false });
  });
  it("declares a bounded audit window without deleting older history", async () => {
    const { t, owner, args, teamId } = await setup();
    await t.run(async ctx => { for (let i = 0; i < 105; i++) await ctx.db.insert("events", { teamId, actor: "user_owner", kind: "synthetic.retained", entityId: teamId, at: i }); });
    await owner.mutation(api.teams.deleteEmpty, args);
    const receipt = await owner.query(api.teams.deletionAudit, { teamId });
    expect(receipt.hasMore).toBe(true);
    expect(receipt.events).toHaveLength(100);
    expect(await t.run(ctx => ctx.db.query("events").withIndex("by_team", q => q.eq("teamId", teamId)).collect())).toHaveLength(107);
  });
  it.each(["awaiting_approval", "queued", "running", "completed", "failed", "cancelled"] as const)("blocks %s runs without mutating their lifecycle", async status => {
    const { t, owner, args, teamId } = await setup();
    const runId = await t.run(async ctx => {
      const targetId = await ctx.db.insert("targets", { teamId, name: "Synthetic", origin: "https://fixture.reprorelay.dev", enabled: false, createdBy: "user_owner" });
      const reportId = await ctx.db.insert("reports", { teamId, targetId, title: "Synthetic", description: "In-memory state coverage, not execution evidence.", createdBy: "user_owner" });
      const id = await ctx.db.insert("runs", { teamId, targetId, reportId, status, requestedBy: "user_owner", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "Synthetic" }] } });
      await ctx.db.delete("reports", reportId); await ctx.db.delete("targets", targetId);
      return id;
    });
    expect((await owner.query(api.teams.deletionContext, { teamId })).blockers).toEqual(["runs"]);
    await expect(owner.mutation(api.teams.deleteEmpty, args)).rejects.toThrow("TEAM_NOT_EMPTY");
    expect((await t.run(ctx => ctx.db.get("runs", runId)))?.status).toBe(status);
  });
  it("commits one tombstone and audit under duplicate submissions", async () => {
    const { owner, args, teamId } = await setup();
    const outcomes = await Promise.allSettled([owner.mutation(api.teams.deleteEmpty, args), owner.mutation(api.teams.deleteEmpty, args)]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await owner.query(api.teams.deletionAudit, { teamId })).events.filter(event => event.kind === "team.deleted_empty")).toHaveLength(1);
  });
  it.each(["membership", "target", "invitation"] as const)("cannot strand a concurrent %s write", async kind => {
    for (const deleteFirst of [true, false]) {
    const { owner, args, teamId } = await setup();
    const write = () => kind === "membership" ? owner.mutation(api.teams.setMember, { teamId, subject: "user_new", role: "viewer" }) : kind === "target" ? owner.mutation(api.targets.register, { teamId, name: "Racing target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true }) : owner.mutation(api.invitations.create, { teamId, role: "viewer", tokenHash: "a".repeat(64), grantReviewed: true });
    const outcomes = await Promise.allSettled(deleteFirst ? [owner.mutation(api.teams.deleteEmpty, args), write()] : [write(), owner.mutation(api.teams.deleteEmpty, args)]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    if (outcomes[deleteFirst ? 0 : 1].status === "fulfilled") expect(await owner.query(api.teams.mine, {})).toEqual([]);
    else expect(await owner.query(api.teams.deletionContext, { teamId })).toMatchObject({ canDelete: false });
    }
  });
});
