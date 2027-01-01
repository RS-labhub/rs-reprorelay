/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();

const modules = import.meta.glob("../../convex/**/*.ts");
const actions = [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }];
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const admin = t.withIdentity({ subject: "user_admin" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner", org_id: "org_untrusted" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic queue team" });
  for (const [subject, role] of [["user_admin", "admin"], ["user_developer", "developer"], ["user_viewer", "viewer"]] as const) await owner.mutation(api.teams.setMember, { teamId, subject, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic checkout", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic discount bug", description: "Expected one discount." });
  const runId = await developer.mutation(api.runs.request, { reportId, path: "/checkout", actions });
  return { t, owner, admin, developer, viewer, outsider, teamId, targetId, reportId, runId };
}

describe("approval queue authorization and immutable review", () => {
  it("requires a real identity and database membership before reading any queue", async () => {
    const { t, owner, outsider, teamId } = await setup();
    await expect(t.query(api.runs.queue, { teamId })).rejects.toThrow("UNAUTHENTICATED");
    await outsider.mutation(api.teams.create, { name: "Unrelated team" });
    await expect(outsider.query(api.runs.queue, { teamId })).rejects.toThrow("FORBIDDEN");
    const otherId = await outsider.mutation(api.teams.create, { name: "Another unrelated team" });
    await expect(owner.query(api.runs.queue, { teamId: otherId })).rejects.toThrow("FORBIDDEN");
  });
  it("lets all members read, derives eligibility from the database, and denies viewer/developer writes", async () => {
    const { owner, admin, developer, viewer, teamId, reportId, runId } = await setup();
    for (const client of [developer, viewer]) {
      const queue = await client.query(api.runs.queue, { teamId });
      expect(queue.canManage).toBe(false);
      expect(queue.awaiting[0]).toMatchObject({ runId, canApprove: false, canCancel: false, approvalBlock: "role" });
      await expect(client.mutation(api.runs.approve, { runId })).rejects.toThrow("FORBIDDEN");
      await expect(client.mutation(api.runs.cancel, { runId })).rejects.toThrow("FORBIDDEN");
    }
    expect((await admin.query(api.runs.queue, { teamId })).awaiting[0]).toMatchObject({ canApprove: true, canCancel: true, approvalBlock: null });
    const ownRun = await owner.mutation(api.runs.request, { reportId, path: "/", actions });
    const self = (await owner.query(api.runs.queue, { teamId })).awaiting.find((entry) => entry.runId === ownRun);
    expect(self).toMatchObject({ canApprove: false, canCancel: true, approvalBlock: "self", requestedByCurrentUser: true });
    await expect(owner.mutation(api.runs.approve, { runId: ownRun })).rejects.toThrow("INDEPENDENT_APPROVAL_REQUIRED");
    await owner.mutation(api.runs.cancel, { runId: ownRun });
  });
  it("never joins or reveals foreign-team report/target data through a forged run relationship", async () => {
    const { t, owner, outsider, admin, teamId, runId } = await setup();
    const foreignTeam = await outsider.mutation(api.teams.create, { name: "Foreign team" });
    const foreignTarget = await outsider.mutation(api.targets.register, { teamId: foreignTeam, name: "FOREIGN_TARGET_MARKER", origin: "https://foreign.reprorelay.dev", authorizedToTest: true });
    const foreignReport = await outsider.mutation(api.reports.create, { teamId: foreignTeam, targetId: foreignTarget, title: "FOREIGN_REPORT_MARKER", description: "FOREIGN_DESCRIPTION_MARKER" });
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { reportId: foreignReport, targetId: foreignTarget }); });
    const queue = await admin.query(api.runs.queue, { teamId });
    expect(queue.awaiting[0]).toMatchObject({ runId, report: null, target: null, plan: null, canApprove: false, canCancel: true, approvalBlock: "invalid_context" });
    expect(JSON.stringify(queue)).not.toMatch(/FOREIGN_|foreign\.reprorelay/);
    await expect(outsider.mutation(api.runs.approve, { runId })).rejects.toThrow("FORBIDDEN");
    await expect(outsider.mutation(api.runs.cancel, { runId })).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.runs.cancel, { runId });
  });
  it("withholds invalid/mismatched stored plans and blocks disabled targets while retaining allowed cancellation", async () => {
    const { t, owner, admin, teamId, targetId, runId } = await setup();
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    expect((await admin.query(api.runs.queue, { teamId })).awaiting[0]).toMatchObject({ canApprove: false, canCancel: true, approvalBlock: "target_disabled" });
    await expect(admin.mutation(api.runs.approve, { runId })).rejects.toThrow("TARGET_DISABLED");
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: true });
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { plan: { version: 1, origin: "https://different.reprorelay.dev", path: "/", actions } }); });
    expect((await admin.query(api.runs.queue, { teamId })).awaiting[0]).toMatchObject({ plan: null, approvalBlock: "invalid_context", canApprove: false });
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "click", selector: "body" }] } }); });
    expect((await admin.query(api.runs.queue, { teamId })).awaiting[0].plan).toBeNull();
    await admin.mutation(api.runs.cancel, { runId });
  });
  it("shows only oldest bounded pending/queued records for the selected team and reports truncation honestly", async () => {
    const { t, admin, teamId, targetId, reportId, runId } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.delete("runs", runId);
      for (const status of ["awaiting_approval", "queued", "running", "completed", "failed", "cancelled"] as const) {
        for (let i = 0; i < (status === "awaiting_approval" || status === "queued" ? 51 : 1); i++) await ctx.db.insert("runs", { teamId, targetId, reportId, requestedBy: "user_developer", status, plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: `/step-${i}`, actions } });
      }
    });
    const queue = await admin.query(api.runs.queue, { teamId });
    expect(queue.awaiting).toHaveLength(50);
    expect(queue.queued).toHaveLength(50);
    expect(queue.hasMoreAwaiting).toBe(true);
    expect(queue.hasMoreQueued).toBe(true);
    expect(queue.awaiting[0].plan?.path).toBe("/step-0");
    expect(queue.awaiting[49].plan?.path).toBe("/step-49");
    expect(queue.queued.every((entry) => entry.status === "queued" && !entry.canApprove && entry.canCancel)).toBe(true);
  });
  it("approves the stored exact plan independently and appends one atomic approval event without claiming", async () => {
    const { owner, admin, developer, teamId, runId } = await setup();
    const original = await developer.query(api.runs.get, { runId });
    const before = await owner.query(api.teams.events, { teamId });
    await admin.query(api.runs.queue, { teamId });
    expect(await owner.query(api.teams.events, { teamId })).toEqual(before);
    await admin.mutation(api.runs.approve, { runId });
    const approved = await developer.query(api.runs.get, { runId });
    expect(approved).toMatchObject({ plan: original.plan, status: "queued", approvedBy: "user_admin" });
    expect(approved.claimedBy).toBeUndefined();
    expect((await admin.query(api.runs.queue, { teamId })).queued[0]).toMatchObject({ runId, canApprove: false, approvalBlock: "already_approved" });
    await expect(admin.mutation(api.runs.approve, { runId })).rejects.toThrow("INVALID_STATE");
    const events = await owner.query(api.teams.events, { teamId });
    expect(events.filter((event) => event.kind === "run.approved" && event.entityId === runId)).toHaveLength(1);
    expect(events.some((event) => event.kind === "run.claimed")).toBe(false);
  });
  it("rechecks demotion/revocation and race states rather than trusting previously displayed actions", async () => {
    const { owner, admin, developer, teamId, runId } = await setup();
    expect((await admin.query(api.runs.queue, { teamId })).awaiting[0].canApprove).toBe(true);
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_admin", role: "viewer" });
    await expect(admin.mutation(api.runs.approve, { runId })).rejects.toThrow("FORBIDDEN");
    await expect(admin.mutation(api.runs.cancel, { runId })).rejects.toThrow("FORBIDDEN");
    expect((await admin.query(api.runs.queue, { teamId })).canManage).toBe(false);
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_admin", role: "admin" });
    await admin.mutation(api.runs.approve, { runId });
    await developer.mutation(api.runs.claimNext, { teamId });
    await expect(admin.mutation(api.runs.cancel, { runId })).rejects.toThrow("INVALID_STATE");
    expect((await admin.query(api.runs.queue, { teamId })).queued).toEqual([]);
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_admin" });
    await expect(admin.query(api.runs.queue, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(admin.mutation(api.runs.approve, { runId })).rejects.toThrow("FORBIDDEN");
  });
  it("cancels only pending/queued runs, records the decision once, and does not require the target to stay enabled", async () => {
    const { owner, admin, developer, teamId, targetId, reportId, runId } = await setup();
    await admin.mutation(api.runs.approve, { runId });
    const pending = await developer.mutation(api.runs.request, { reportId, path: "/", actions });
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    await admin.mutation(api.runs.cancel, { runId });
    await admin.mutation(api.runs.cancel, { runId: pending });
    await expect(admin.mutation(api.runs.cancel, { runId })).rejects.toThrow("INVALID_STATE");
    const queue = await admin.query(api.runs.queue, { teamId });
    expect(queue.awaiting).toEqual([]);
    expect(queue.queued).toEqual([]);
    expect((await owner.query(api.teams.events, { teamId })).filter((event) => event.kind === "run.cancelled")).toHaveLength(2);
  });
});
