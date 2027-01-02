/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const viewer = t.withIdentity({ subject: "user_viewer" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic report editing" });
  for (const [subject, role] of [["user_developer", "developer"], ["user_viewer", "viewer"], ["user_admin", "admin"]] as const) await owner.mutation(api.teams.setMember, { teamId, subject, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Original title", description: "Original description" });
  const expected = { title: "Original title", description: "Original description", revision: 0 };
  const input = { teamId, reportId, expected, title: "Updated title", description: "Updated description" };
  return { t, owner, developer, viewer, outsider, teamId, targetId, reportId, expected, input };
}

describe("report editing authorization and consistency", () => {
  it("denies anonymous, forged-role outsiders and viewers without changing records or audits", async () => {
    const s = await setup();
    const before = await s.owner.query(api.teams.events, { teamId: s.teamId });
    for (const [client, code] of [[s.t, "UNAUTHENTICATED"], [s.outsider, "FORBIDDEN"], [s.viewer, "FORBIDDEN"]] as const) {
      await expect(client.mutation(api.reports.update, s.input)).rejects.toThrow(code);
    }
    expect((await s.owner.query(api.reports.get, { reportId: s.reportId })).report).toMatchObject({ title: s.expected.title, description: s.expected.description });
    expect(await s.owner.query(api.teams.events, { teamId: s.teamId })).toEqual(before);
  });

  it("rejects forged team/report joins, lost membership and database role demotion", async () => {
    const s = await setup();
    const other = await s.owner.mutation(api.teams.create, { name: "Other owned team" });
    await expect(s.owner.mutation(api.reports.update, { ...s.input, teamId: other })).rejects.toThrow("NOT_FOUND");
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_developer", role: "viewer" });
    await expect(s.developer.mutation(api.reports.update, s.input)).rejects.toThrow("FORBIDDEN");
    await s.owner.mutation(api.teams.removeMember, { teamId: s.teamId, subject: "user_developer" });
    await expect(s.developer.mutation(api.reports.update, s.input)).rejects.toThrow("FORBIDDEN");
  });

  it("rejects stale, forged and invalid revisions, concurrent overwrites and ABA snapshots", async () => {
    const s = await setup();
    for (const expected of [{ ...s.expected, title: "Forged" }, { ...s.expected, revision: -1 }, { ...s.expected, revision: 0.5 }]) await expect(s.developer.mutation(api.reports.update, { ...s.input, expected })).rejects.toThrow("REPORT_CHANGED");
    const settled = await Promise.allSettled([s.developer.mutation(api.reports.update, s.input), s.owner.mutation(api.reports.update, { ...s.input, title: "Concurrent title" })]);
    expect(settled.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const saved = (await s.owner.query(api.reports.get, { reportId: s.reportId })).report;
    expect(saved.revision).toBe(1);
    await s.owner.mutation(api.reports.update, { ...s.input, title: s.expected.title, description: s.expected.description, expected: { title: saved.title, description: saved.description, revision: 1 } });
    await expect(s.developer.mutation(api.reports.update, s.input)).rejects.toThrow("REPORT_CHANGED");
  });

  it("validates bounded inert text and preserves target, author, plan snapshots, approvals and unrelated reports", async () => {
    const s = await setup();
    for (const [title, description] of [[" ", "Valid"], ["x".repeat(161), "Valid"], ["Valid", " "], ["Valid", "x".repeat(4001)]]) await expect(s.developer.mutation(api.reports.update, { ...s.input, title, description })).rejects.toThrow();
    const runId = await s.developer.mutation(api.runs.request, { reportId: s.reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="status"]', expected: "Open" }] });
    await s.owner.mutation(api.runs.approve, { runId });
    const before = (await s.owner.query(api.reports.get, { reportId: s.reportId })).runs;
    await s.owner.mutation(api.targets.setEnabled, { targetId: s.targetId, enabled: false });
    await s.developer.mutation(api.reports.update, { ...s.input, title: "  Literal <tag>  ", description: "  Literal <script>inert</script>.  " });
    const after = await s.viewer.query(api.reports.get, { reportId: s.reportId });
    expect(after.report).toMatchObject({ title: "Literal <tag>", description: "Literal <script>inert</script>.", revision: 1, targetId: s.targetId, createdBy: "user_developer" });
    expect(after.runs).toEqual(before);
    const events = await s.owner.query(api.teams.events, { teamId: s.teamId });
    expect(events.filter(event => event.kind === "report.updated")).toHaveLength(1);
    await s.owner.mutation(api.reports.update, { ...s.input, title: after.report.title, description: after.report.description, expected: { title: after.report.title, description: after.report.description, revision: 1 } });
    expect(await s.owner.query(api.teams.events, { teamId: s.teamId })).toEqual(events);
  });

  it("denies deletion without current writer membership, matching team, review and current snapshot", async () => {
    const s = await setup();
    const input = { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true };
    const before = await s.owner.query(api.teams.events, { teamId: s.teamId });
    for (const [client, code] of [[s.t, "UNAUTHENTICATED"], [s.outsider, "FORBIDDEN"], [s.viewer, "FORBIDDEN"]] as const) await expect(client.mutation(api.reports.remove, input)).rejects.toThrow(code);
    const other = await s.owner.mutation(api.teams.create, { name: "Other team" });
    await expect(s.owner.mutation(api.reports.remove, { ...input, teamId: other })).rejects.toThrow("NOT_FOUND");
    await expect(s.owner.mutation(api.reports.remove, { ...input, reviewedDeletion: false })).rejects.toThrow("REPORT_DELETION_REVIEW_REQUIRED");
    await expect(s.owner.mutation(api.reports.remove, { ...input, expected: { ...s.expected, title: "Old title" } })).rejects.toThrow("REPORT_CHANGED");
    expect((await s.owner.query(api.teams.events, { teamId: s.teamId })).filter(event => event.kind.startsWith("report."))).toEqual(before.filter(event => event.kind.startsWith("report.")));
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_developer", role: "viewer" });
    await expect(s.developer.mutation(api.reports.remove, input)).rejects.toThrow("FORBIDDEN");
    await s.owner.mutation(api.teams.removeMember, { teamId: s.teamId, subject: "user_developer" });
    await expect(s.developer.mutation(api.reports.remove, input)).rejects.toThrow("FORBIDDEN");
  });

  for (const status of ["awaiting_approval", "queued", "running", "completed", "failed", "cancelled"] as const) it(`blocks deletion with a ${status} run without changing the run or audit`, async () => {
    const s = await setup();
    const runId = await s.developer.mutation(api.runs.request, { reportId: s.reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="status"]', expected: "Open" }] });
    await s.t.run(ctx => ctx.db.patch("runs", runId, { status }));
    const before = await s.owner.query(api.teams.events, { teamId: s.teamId });
    expect((await s.owner.query(api.reports.get, { reportId: s.reportId })).deletion).toEqual({ hasRuns: true, hasSessions: false });
    await expect(s.developer.mutation(api.reports.remove, { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true })).rejects.toThrow("REPORT_HAS_HISTORY");
    expect(await s.t.run(ctx => ctx.db.get("runs", runId))).toMatchObject({ status, reportId: s.reportId });
    expect(await s.owner.query(api.teams.events, { teamId: s.teamId })).toEqual(before);
  });

  for (const state of ["quarantined", "shared", "deleted"] as const) it(`blocks deletion with ${state} saved sessions, including expired/deleted history`, async () => {
    const s = await setup();
    await s.t.run(async ctx => {
      const membership = await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", s.teamId).eq("subject", "user_developer")).unique();
      await ctx.db.insert("captures", { teamId: s.teamId, reportId: s.reportId, targetId: s.targetId, uploaderMembershipId: membership!._id, requestId: "synthetic_session", createdAt: 1, expiresAt: 2, state });
    });
    expect((await s.viewer.query(api.reports.get, { reportId: s.reportId })).deletion).toEqual({ hasRuns: false, hasSessions: true });
    await expect(s.owner.mutation(api.reports.remove, { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true })).rejects.toThrow("REPORT_HAS_HISTORY");
  });

  it("deletes only an empty report, retains the audit, rejects replay and serializes a racing request", async () => {
    const s = await setup();
    const other = await s.developer.mutation(api.reports.create, { teamId: s.teamId, targetId: s.targetId, title: "Keep me", description: "Unrelated report" });
    await s.developer.mutation(api.reports.remove, { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true });
    expect(await s.t.run(ctx => ctx.db.get("reports", s.reportId))).toBeNull();
    expect((await s.viewer.query(api.reports.list, { teamId: s.teamId })).map(report => report._id)).toEqual([other]);
    await expect(s.owner.query(api.reports.get, { reportId: s.reportId })).rejects.toThrow("NOT_FOUND");
    await expect(s.owner.mutation(api.reports.remove, { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true })).rejects.toThrow("NOT_FOUND");
    const events = await s.owner.query(api.teams.events, { teamId: s.teamId });
    expect(events.filter(event => event.kind === "report.deleted")).toHaveLength(1);
    expect(events.find(event => event.kind === "report.deleted")).toMatchObject({ entityId: s.reportId, actor: "user_developer" });
    const raced = await Promise.allSettled([
      s.owner.mutation(api.reports.remove, { teamId: s.teamId, reportId: other, expected: { title: "Keep me", description: "Unrelated report", revision: 0 }, reviewedDeletion: true }),
      s.developer.mutation(api.runs.request, { reportId: other, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="status"]', expected: "Open" }] }),
    ]);
    expect(raced.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const retained = await s.t.run(ctx => ctx.db.get("reports", other));
    const runs = await s.t.run(ctx => ctx.db.query("runs").withIndex("by_report", q => q.eq("reportId", other)).take(1));
    expect(Boolean(retained)).toBe(runs.length === 1);
  });

  it("rolls back report edits and deletion if their audit write fails", async () => {
    const s = await setup();
    const before = await s.owner.query(api.teams.events, { teamId: s.teamId });
    const spy = vi.spyOn(auth, "audit");
    try {
      spy.mockRejectedValueOnce(new Error("Synthetic report audit failure"));
      await expect(s.owner.mutation(api.reports.update, s.input)).rejects.toThrow("Synthetic report audit failure");
      spy.mockRejectedValueOnce(new Error("Synthetic report audit failure"));
      await expect(s.owner.mutation(api.reports.remove, { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true })).rejects.toThrow("Synthetic report audit failure");
    } finally { spy.mockRestore(); }
    expect((await s.owner.query(api.reports.get, { reportId: s.reportId })).report).toMatchObject({ title: s.expected.title, description: s.expected.description });
    expect(await s.owner.query(api.teams.events, { teamId: s.teamId })).toEqual(before);
  });

  it("rejects malformed report-to-target joins for both management writes", async () => {
    const s = await setup();
    const other = await s.owner.mutation(api.teams.create, { name: "Foreign target team" });
    const targetId = await s.owner.mutation(api.targets.register, { teamId: other, name: "Foreign app", origin: "https://foreign.reprorelay.dev", authorizedToTest: true });
    await s.t.run(ctx => ctx.db.patch("reports", s.reportId, { targetId }));
    await expect(s.owner.mutation(api.reports.update, s.input)).rejects.toThrow("NOT_FOUND");
    await expect(s.owner.mutation(api.reports.remove, { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true })).rejects.toThrow("NOT_FOUND");
  });

  it("retains a replay-video tombstone even if its run has disappeared", async () => {
    const s = await setup();
    const runId = await s.developer.mutation(api.runs.request, { reportId: s.reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="status"]', expected: "Open" }] });
    await s.t.run(async ctx => {
      const member = await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", s.teamId).eq("subject", "user_developer")).unique();
      await ctx.db.insert("replayVideos", { teamId: s.teamId, reportId: s.reportId, targetId: s.targetId, runId, uploadedBy: "user_developer", uploaderMembershipId: member!._id, createdAt: 1, expiresAt: 2, ingestUntil: 2, state: "deleted", chunkCount: 0, byteLength: 0 });
      await ctx.db.delete("runs", runId);
    });
    expect((await s.owner.query(api.reports.get, { reportId: s.reportId })).deletion).toEqual({ hasRuns: false, hasSessions: true });
    await expect(s.owner.mutation(api.reports.remove, { teamId: s.teamId, reportId: s.reportId, expected: s.expected, reviewedDeletion: true })).rejects.toThrow("REPORT_HAS_HISTORY");
  });
});
