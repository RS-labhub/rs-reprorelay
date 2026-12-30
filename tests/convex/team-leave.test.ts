/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";
import { syntheticPng } from "../fixtures/evidence-png";

const modules = import.meta.glob("../../convex/**/*.ts");
async function setup() {
  const t = convexTest(schema, modules), owner = t.withIdentity({ subject: "user_owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Departure fixture" });
  for (const role of ["viewer", "developer", "admin"] as const) await owner.mutation(api.teams.setMember, { teamId, subject: `user_${role}`, role });
  const args = { teamId, expectedTeamName: "Departure fixture", leaveReviewed: true };
  return { t, owner, teamId, args };
}

describe("self-only team departure", () => {
  it("denies anonymous and nonmember callers even when they claim an owner role", async () => {
    const { t, args } = await setup();
    await expect(t.mutation(api.teams.leave, args)).rejects.toThrow("UNAUTHENTICATED");
    await expect(t.withIdentity({ subject: "user_outsider", role: "owner" }).mutation(api.teams.leave, args)).rejects.toThrow("FORBIDDEN");
  });
  it("requires explicit exact-team review and never accepts an actor override", async () => {
    const { t, owner, teamId, args } = await setup(), viewer = t.withIdentity({ subject: "user_viewer" });
    await expect(viewer.mutation(api.teams.leave, { ...args, leaveReviewed: false })).rejects.toThrow("LEAVE_REVIEW_REQUIRED");
    await expect(viewer.mutation(api.teams.leave, { ...args, expectedTeamName: "Different team" })).rejects.toThrow("TEAM_CHANGED");
    // @ts-expect-error A caller cannot choose another person to remove.
    await expect(viewer.mutation(api.teams.leave, { ...args, subject: "user_owner" })).rejects.toThrow();
    expect(await owner.query(api.teams.members, { teamId })).toHaveLength(4);
  });
  it("lets viewers, developers and admins leave themselves without deleting team data or others", async () => {
    for (const role of ["viewer", "developer", "admin"] as const) {
      const { t, owner, teamId, args } = await setup(), member = t.withIdentity({ subject: `user_${role}` });
      const before = await owner.query(api.teams.members, { teamId });
      await member.mutation(api.teams.leave, args);
      const after = await owner.query(api.teams.members, { teamId });
      expect(after.map(entry => entry.subject)).toEqual(before.filter(entry => entry.subject !== `user_${role}`).map(entry => entry.subject));
      expect((await owner.query(api.teams.mine, {}))[0].team?._id).toBe(teamId);
      expect(await member.query(api.teams.mine, {})).toEqual([]);
      await expect(member.query(api.teams.members, { teamId })).rejects.toThrow("FORBIDDEN");
      await expect(member.mutation(api.teams.leave, args)).rejects.toThrow("FORBIDDEN");
      expect((await owner.query(api.teams.events, { teamId })).filter(event => event.kind === "membership.left")).toMatchObject([{ actor: `user_${role}`, entityId: `user_${role}`, teamId }]);
    }
  });
  it("protects the last owner and permits departure only after another owner exists", async () => {
    const { t, owner, teamId, args } = await setup();
    await expect(owner.mutation(api.teams.leave, args)).rejects.toThrow("LAST_OWNER");
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
    await owner.mutation(api.teams.leave, args);
    const second = t.withIdentity({ subject: "user_second" });
    expect((await second.query(api.teams.members, { teamId })).filter(entry => entry.role === "owner")).toHaveLength(1);
    await expect(second.mutation(api.teams.leave, args)).rejects.toThrow("LAST_OWNER");
  });
  it("prevents two owners from racing to abandon the team", async () => {
    const { t, owner, teamId, args } = await setup();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
    const outcomes = await Promise.allSettled([owner.mutation(api.teams.leave, args), t.withIdentity({ subject: "user_second" }).mutation(api.teams.leave, args)]);
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    expect((await t.run(ctx => ctx.db.query("memberships").withIndex("by_team_role", q => q.eq("teamId", teamId).eq("role", "owner")).take(2)))).toHaveLength(1);
  });
  it("rolls departure back if the atomic audit fails", async () => {
    const { t, owner, teamId, args } = await setup();
    const spy = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    try { await expect(t.withIdentity({ subject: "user_viewer" }).mutation(api.teams.leave, args)).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE"); }
    finally { spy.mockRestore(); }
    expect((await owner.query(api.teams.members, { teamId })).some(entry => entry.subject === "user_viewer")).toBe(true);
    expect((await owner.query(api.teams.events, { teamId })).some(event => event.kind === "membership.left")).toBe(false);
  });
  it("limits departure to the chosen membership", async () => {
    const { t, owner, teamId, args } = await setup(), viewer = t.withIdentity({ subject: "user_viewer" });
    const otherTeamId = await viewer.mutation(api.teams.create, { name: "Other owned team" });
    await viewer.mutation(api.teams.leave, args);
    expect((await viewer.query(api.teams.mine, {})).map(entry => entry.team?._id)).toEqual([otherTeamId]);
    expect((await owner.query(api.teams.members, { teamId })).some(entry => entry.subject === "user_owner")).toBe(true);
  });
  it("rechecks revoked membership and changed ownership after review", async () => {
    const { t, owner, teamId, args } = await setup();
    const viewer = t.withIdentity({ subject: "user_viewer" });
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_viewer" });
    await expect(viewer.mutation(api.teams.leave, args)).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_second" });
    await expect(owner.mutation(api.teams.leave, args)).rejects.toThrow("LAST_OWNER");
    expect((await owner.query(api.teams.events, { teamId })).filter(event => event.kind === "membership.left")).toEqual([]);
  });
  it("commits only one departure audit under duplicate concurrent submissions", async () => {
    const { t, owner, teamId, args } = await setup(), viewer = t.withIdentity({ subject: "user_viewer" });
    const outcomes = await Promise.allSettled([viewer.mutation(api.teams.leave, args), viewer.mutation(api.teams.leave, args)]);
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    expect((await owner.query(api.teams.events, { teamId })).filter(event => event.kind === "membership.left")).toHaveLength(1);
    expect(await owner.query(api.teams.members, { teamId })).toHaveLength(3);
  });
  it.each(["demotion", "removal"] as const)("retains an owner when departure races with the other owner's self-%s", async change => {
    const { t, owner, teamId, args } = await setup();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
    const second = t.withIdentity({ subject: "user_second" });
    const outcomes = await Promise.allSettled([
      owner.mutation(api.teams.leave, args),
      change === "demotion"
        ? second.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "viewer" })
        : second.mutation(api.teams.removeMember, { teamId, subject: "user_second" }),
    ]);
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find(outcome => outcome.status === "rejected");
    expect(String(rejected?.reason)).toContain("LAST_OWNER");
    expect(await t.run(ctx => ctx.db.query("memberships").withIndex("by_team_role", q => q.eq("teamId", teamId).eq("role", "owner")).take(2))).toHaveLength(1);
  });
  it.each(["demotion", "removal"] as const)("retains an owner when the departing owner concurrently requests another owner's %s", async change => {
    const { t, owner, teamId, args } = await setup();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
    const outcomes = await Promise.allSettled([
      owner.mutation(api.teams.leave, args),
      change === "demotion"
        ? owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "viewer" })
        : owner.mutation(api.teams.removeMember, { teamId, subject: "user_second" }),
    ]);
    expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find(outcome => outcome.status === "rejected");
    expect(String(rejected?.reason)).toMatch(/LAST_OWNER|FORBIDDEN/);
    expect(await t.run(ctx => ctx.db.query("memberships").withIndex("by_team_role", q => q.eq("teamId", teamId).eq("role", "owner")).take(2))).toHaveLength(1);
  });
  it("preserves every team record, run state, artifact byte and historical event when a member leaves", async () => {
    const { t, owner, teamId, args } = await setup();
    const png = syntheticPng();
    const storageId = await t.run(async ctx => {
      // In-memory synthetic retention records only, never a live backend or browser run.
      const targetId = await ctx.db.insert("targets", { teamId, name: "Synthetic retained target", origin: "https://fixture.reprorelay.invalid", enabled: true, createdBy: "user_developer" });
      const reportId = await ctx.db.insert("reports", { teamId, targetId, title: "Synthetic retained report", description: "Retention fixture, not execution evidence.", createdBy: "user_developer" });
      let completedRunId;
      for (const status of ["awaiting_approval", "queued", "running", "completed", "failed", "cancelled"] as const) {
        const runId = await ctx.db.insert("runs", { teamId, targetId, reportId, status, requestedBy: "user_developer", plan: { version: 1, origin: "https://fixture.reprorelay.invalid", path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="retained"]', expected: "Synthetic" }] } });
        if (status === "completed") completedRunId = runId;
      }
      if (!completedRunId) throw new Error("SYNTHETIC_RUN_MISSING");
      const stored = await ctx.storage.store(new Blob([png], { type: "image/png" }));
      await ctx.db.insert("evidence", { teamId, runId: completedRunId, uploadedBy: "user_developer", source: "manual", state: "quarantined", storageId: stored, expiresAt: Date.now() + 100_000 });
      await ctx.db.insert("patchProposals", { teamId, runId: completedRunId, proposedBy: "user_developer", baseCommit: "a".repeat(40), summary: "Synthetic retained proposal", diff: "Inert retention fixture.", status: "pending_review" });
      await ctx.db.insert("invitations", { teamId, tokenHash: "a".repeat(64), role: "viewer", issuedBy: "user_owner", expiresAt: Date.now() + 100_000, state: "pending" });
      return stored;
    });
    const snapshot = () => t.run(async ctx => Promise.all((["teams", "targets", "reports", "runs", "evidence", "patchProposals", "invitations"] as const).map(table => ctx.db.query(table).collect())));
    const before = await snapshot();
    const history = await owner.query(api.teams.events, { teamId });
    await t.withIdentity({ subject: "user_developer" }).mutation(api.teams.leave, args);
    expect(await snapshot()).toEqual(before);
    const artifactBytes = await t.run(async ctx => (await ctx.storage.get(storageId))?.arrayBuffer() ?? null);
    expect(artifactBytes).toEqual(png);
    const afterHistory = await owner.query(api.teams.events, { teamId });
    expect(afterHistory).toEqual(expect.arrayContaining(history));
    expect(afterHistory).toHaveLength(history.length + 1);
    expect(afterHistory.filter(event => event.kind === "membership.left")).toMatchObject([{ teamId, actor: "user_developer", entityId: "user_developer" }]);
  });
});
