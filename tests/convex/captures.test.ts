/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
const origin = "https://fixture.reprorelay.dev";
const capture = { version: 1 as const, kind: "reporter_steps" as const, origin, path: "/navigation", clicks: [{ kind: "click" as const, selector: '[data-testid="menu-toggle"]' }] };
const reviewedPlan = { version: 1 as const, origin, path: "/navigation", actions: [capture.clicks[0], { kind: "assert_text" as const, selector: '[data-testid="panel-status"]', expected: "Open" }] };
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic capture team" });
  for (const [subject, role] of [["user_developer", "developer"], ["user_viewer", "viewer"]] as const) await owner.mutation(api.teams.setMember, { teamId, subject, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic navigation", origin, authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic menu bug", description: "The menu stays closed." });
  const args = { teamId, reportId, requestId: "synthetic_request_1", consentedToCapture: true, reviewedPlan, reviewedForSensitiveData: true };
  const enable = () => owner.mutation(api.captures.configureTarget, { teamId, targetId, enabled: true, installedAndAuthorized: true });
  return { t, owner, developer, viewer, outsider, teamId, targetId, reportId, args, enable };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("private session history and independent sharing", () => {
  async function saved() {
    const s = await setup(); await s.enable();
    const receipt = await s.developer.mutation(api.captures.save, s.args);
    const key = { teamId: s.teamId, reportId: s.reportId, captureId: receipt.captureId };
    const share = { ...key, reviewedPlan, reviewedForSensitiveData: true, shareWithTeam: true };
    return { ...s, receipt, key, share };
  }
  it("denies anonymous and outsider history and content reads despite forged claims", async () => {
    const s = await saved();
    for (const [client, code] of [[s.t, "UNAUTHENTICATED"], [s.outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).rejects.toThrow(code);
      await expect(client.mutation(api.captures.read, s.key)).rejects.toThrow(code);
      await expect(client.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow(code);
    }
    expect((await s.viewer.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries).toEqual([]);
    await expect(s.viewer.mutation(api.captures.read, s.key)).rejects.toThrow("FORBIDDEN");
  });
  it("does not leak quarantined content in metadata, ordinary report reads or other developers' history", async () => {
    const s = await saved();
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_peer", role: "developer" });
    const peer = s.t.withIdentity({ subject: "user_peer" });
    expect((await peer.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries).toEqual([]);
    await expect(peer.mutation(api.captures.read, s.key)).rejects.toThrow("FORBIDDEN");
    const history = await s.owner.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId });
    expect(history.entries).toHaveLength(1);
    expect(JSON.stringify(history)).not.toContain("menu-toggle");
    expect(JSON.stringify(await s.owner.query(api.reports.get, { reportId: s.reportId }))).not.toContain("menu-toggle");
    expect((await s.developer.mutation(api.captures.read, s.key)).plan).toEqual(reviewedPlan);
    const reads = await s.t.run((ctx) => ctx.db.query("events").withIndex("by_team_entity_at", q => q.eq("teamId", s.teamId).eq("entityId", s.receipt.captureId)).collect());
    expect(reads.filter(e => e.kind === "capture.read")).toHaveLength(1);
  });
  it("requires a different current admin or owner and an exact explicitly reviewed plan to share", async () => {
    const s = await saved();
    for (const client of [s.developer, s.viewer]) await expect(client.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow("FORBIDDEN");
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_developer", role: "admin" });
    await expect(s.developer.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow("INDEPENDENT_REVIEW_REQUIRED");
    await expect(s.owner.mutation(api.captures.reviewAndShare, { ...s.share, shareWithTeam: false })).rejects.toThrow("INVALID_CAPTURE_REVIEW");
    await expect(s.owner.mutation(api.captures.reviewAndShare, { ...s.share, reviewedForSensitiveData: false })).rejects.toThrow("INVALID_CAPTURE_REVIEW");
    await expect(s.owner.mutation(api.captures.reviewAndShare, { ...s.share, reviewedPlan: { ...reviewedPlan, path: "/different" } })).rejects.toThrow("CAPTURE_CHANGED");
  });
  it("shares the immutable reviewed plan without extending retention or requesting a run", async () => {
    const s = await saved();
    await s.owner.mutation(api.captures.reviewAndShare, s.share);
    const entry = (await s.viewer.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries[0];
    expect(entry).toMatchObject({ state: "shared", canRead: true, canReview: false, canDelete: false, expiresAt: s.receipt.expiresAt });
    expect((await s.viewer.mutation(api.captures.read, s.key)).plan).toEqual(reviewedPlan);
    expect(await s.t.run(ctx => ctx.db.query("runs").collect())).toEqual([]);
    await expect(s.owner.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow("CAPTURE_CHANGED");
  });
  it("refuses foreign team, report and target relationships for history, reading and sharing", async () => {
    const s = await saved();
    const otherTeam = await s.owner.mutation(api.teams.create, { name: "Other history team" });
    const otherReport = await s.developer.mutation(api.reports.create, { teamId: s.teamId, targetId: s.targetId, title: "Another report", description: "Synthetic context" });
    await expect(s.owner.query(api.captures.history, { teamId: otherTeam, reportId: s.reportId })).rejects.toThrow("NOT_FOUND");
    for (const key of [{ ...s.key, teamId: otherTeam }, { ...s.key, reportId: otherReport }]) {
      await expect(s.owner.mutation(api.captures.read, key)).rejects.toThrow("NOT_FOUND");
      await expect(s.owner.mutation(api.captures.reviewAndShare, { ...s.share, ...key })).rejects.toThrow("NOT_FOUND");
    }
    await s.t.run(ctx => ctx.db.patch("targets", s.targetId, { teamId: otherTeam }));
    await expect(s.owner.mutation(api.captures.read, s.key)).rejects.toThrow("NOT_FOUND");
  });
  it("denies revoked memberships and does not restore private uploader access or self-review after rejoining", async () => {
    const s = await saved();
    await s.owner.mutation(api.teams.removeMember, { teamId: s.teamId, subject: "user_developer" });
    await expect(s.developer.mutation(api.captures.read, s.key)).rejects.toThrow("FORBIDDEN");
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_developer", role: "developer" });
    await expect(s.developer.mutation(api.captures.read, s.key)).rejects.toThrow("FORBIDDEN");
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_developer", role: "admin" });
    await expect(s.developer.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow("INDEPENDENT_REVIEW_REQUIRED");
  });
  it("fails closed for legacy uploads whose uploader identity can no longer be confirmed", async () => {
    const s = await saved();
    await s.t.run(ctx => ctx.db.patch("captures", s.receipt.captureId, { uploadedBy: undefined }));
    await s.owner.mutation(api.teams.removeMember, { teamId: s.teamId, subject: "user_developer" });
    await expect(s.owner.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow("CAPTURE_UNAVAILABLE");
  });
  it("denies reads and sharing at the exact deadline even before scheduled cleanup", async () => {
    const s = await saved();
    vi.spyOn(Date, "now").mockReturnValue(s.receipt.expiresAt);
    await expect(s.owner.mutation(api.captures.read, s.key)).rejects.toThrow("CAPTURE_EXPIRED");
    await expect(s.owner.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow("CAPTURE_EXPIRED");
  });
  it("expires shared plans and allows early deletion of shared plans with minimal history", async () => {
    const s = await saved();
    await s.owner.mutation(api.captures.reviewAndShare, s.share);
    await s.developer.mutation(api.captures.remove, { teamId: s.teamId, captureId: s.receipt.captureId, reviewedDeletion: true });
    expect((await s.viewer.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries[0]).toMatchObject({ state: "deleted", canRead: false });
    await expect(s.viewer.mutation(api.captures.read, s.key)).rejects.toThrow("CAPTURE_UNAVAILABLE");
    const record = await s.t.run(ctx => ctx.db.get("captures", s.receipt.captureId));
    expect(record).not.toHaveProperty("plan");
    const next = await s.developer.mutation(api.captures.save, { ...s.args, requestId: "second_capture" });
    await s.owner.mutation(api.captures.reviewAndShare, { ...s.share, captureId: next.captureId });
    vi.spyOn(Date, "now").mockReturnValue(next.expiresAt);
    await s.t.mutation(internal.captures.expire, { captureId: next.captureId });
    expect(await s.t.run(ctx => ctx.db.get("captures", next.captureId))).toMatchObject({ state: "deleted", deletionReason: "expired" });
  });
  it("creates an explicitly requested, linked immutable run snapshot only from shared live content", async () => {
    const s = await saved();
    const args = { reportId: s.reportId, captureId: s.receipt.captureId, path: reviewedPlan.path, actions: reviewedPlan.actions };
    await expect(s.developer.mutation(api.runs.request, args)).rejects.toThrow("CAPTURE_NOT_SHARED");
    await s.owner.mutation(api.captures.reviewAndShare, s.share);
    await expect(s.viewer.mutation(api.runs.request, args)).rejects.toThrow("FORBIDDEN");
    await expect(s.developer.mutation(api.runs.request, { ...args, path: "/forged" })).rejects.toThrow("CAPTURE_CHANGED");
    const runId = await s.developer.mutation(api.runs.request, args);
    const run = await s.developer.query(api.runs.get, { runId });
    expect(run).toMatchObject({ captureId: s.receipt.captureId, plan: reviewedPlan, status: "awaiting_approval" });
    expect((await s.viewer.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries[0].linkedRuns).toEqual([{ runId, status: "awaiting_approval" }]);
    await expect(s.developer.mutation(api.runs.approve, { runId })).rejects.toThrow("FORBIDDEN");
    await s.developer.mutation(api.captures.remove, { teamId: s.teamId, captureId: s.receipt.captureId, reviewedDeletion: true });
    expect((await s.viewer.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries[0].linkedRuns).toEqual([{ runId, status: "awaiting_approval" }]);
    expect((await s.developer.query(api.runs.get, { runId })).plan).toEqual(reviewedPlan);
    await expect(s.developer.mutation(api.runs.request, args)).rejects.toThrow("CAPTURE_UNAVAILABLE");
  });
  it("rejects foreign capture links and expired sources without inserting a run", async () => {
    const s = await saved();
    await s.owner.mutation(api.captures.reviewAndShare, s.share);
    const reportId = await s.developer.mutation(api.reports.create, { teamId: s.teamId, targetId: s.targetId, title: "Other report", description: "Synthetic" });
    const args = { reportId, captureId: s.receipt.captureId, path: reviewedPlan.path, actions: reviewedPlan.actions };
    await expect(s.developer.mutation(api.runs.request, args)).rejects.toThrow("NOT_FOUND");
    vi.spyOn(Date, "now").mockReturnValue(s.receipt.expiresAt);
    await expect(s.developer.mutation(api.runs.request, { ...args, reportId: s.reportId })).rejects.toThrow("CAPTURE_EXPIRED");
    expect(await s.t.run(ctx => ctx.db.query("runs").collect())).toEqual([]);
  });
  it("rolls back sharing and audited delivery if auditing fails", async () => {
    const s = await saved();
    vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("Synthetic audit failure"));
    await expect(s.owner.mutation(api.captures.reviewAndShare, s.share)).rejects.toThrow();
    expect((await s.t.run(ctx => ctx.db.get("captures", s.receipt.captureId)))?.state).toBe("quarantined");
    vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("Synthetic audit failure"));
    await expect(s.owner.mutation(api.captures.read, s.key)).rejects.toThrow();
  });
  it("bounds history and related runs while withholding invalid relationships", async () => {
    const s = await saved();
    await s.owner.mutation(api.captures.reviewAndShare, s.share);
    for (let i = 0; i < 12; i++) await s.developer.mutation(api.runs.request, { reportId: s.reportId, captureId: s.receipt.captureId, path: reviewedPlan.path, actions: reviewedPlan.actions });
    const first = (await s.owner.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries[0];
    expect(first.linkedRuns).toHaveLength(10);
    expect(first.hasMoreRuns).toBe(true);
    const runId = first.linkedRuns[0].runId;
    await s.t.run(ctx => ctx.db.patch("runs", runId, { plan: { ...reviewedPlan, path: "/wrong" } }));
    const changed = (await s.owner.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries[0];
    expect(changed.omittedRuns).toBe(true);
    expect(changed.linkedRuns.some(run => run.runId === runId)).toBe(false);
    await s.t.run(async ctx => {
      const record = await ctx.db.get("captures", s.receipt.captureId);
      if (!record) throw new Error("Missing synthetic capture");
      const { _id, _creationTime, ...fields } = record;
      expect(_id).toBeDefined(); expect(_creationTime).toBeDefined();
      for (let i = 0; i < 21; i++) await ctx.db.insert("captures", { ...fields, requestId: "synthetic_cap_" + i });
    });
    const history = await s.owner.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId });
    expect(history.entries).toHaveLength(20);
    expect(history.hasMore).toBe(true);
    expect(JSON.stringify(history)).not.toContain("menu-toggle");
  });
  it("keeps history readable after capture opt-out but blocks new requests on a disabled target", async () => {
    const s = await saved();
    await s.owner.mutation(api.captures.reviewAndShare, s.share);
    await s.owner.mutation(api.captures.configureTarget, { teamId: s.teamId, targetId: s.targetId, enabled: false, installedAndAuthorized: false });
    expect((await s.viewer.mutation(api.captures.read, s.key)).plan).toEqual(reviewedPlan);
    await s.owner.mutation(api.targets.setEnabled, { targetId: s.targetId, enabled: false });
    expect((await s.viewer.query(api.captures.history, { teamId: s.teamId, reportId: s.reportId })).entries[0].canRequest).toBe(false);
    await expect(s.developer.mutation(api.runs.request, { reportId: s.reportId, captureId: s.receipt.captureId, path: reviewedPlan.path, actions: reviewedPlan.actions })).rejects.toThrow("TARGET_DISABLED");
  });
});

describe("reporter capture authorization", () => {
  it("denies anonymous, outsider and viewer context and writes despite forged role claims", async () => {
    const s = await setup();
    for (const [client, code] of [[s.t, "UNAUTHENTICATED"], [s.outsider, "FORBIDDEN"], [s.viewer, "FORBIDDEN"]] as const) {
      await expect(client.query(api.captures.context, { teamId: s.teamId, reportId: s.reportId })).rejects.toThrow(code);
      await expect(client.mutation(api.captures.save, s.args)).rejects.toThrow(code);
      await expect(client.mutation(api.captures.configureTarget, { teamId: s.teamId, targetId: s.targetId, enabled: true, installedAndAuthorized: true })).rejects.toThrow(code);
    }
  });
  it("allows only admins/owners to enable capture with explicit installation authorization", async () => {
    const s = await setup();
    await expect(s.developer.mutation(api.captures.configureTarget, { teamId: s.teamId, targetId: s.targetId, enabled: true, installedAndAuthorized: true })).rejects.toThrow("FORBIDDEN");
    await expect(s.owner.mutation(api.captures.configureTarget, { teamId: s.teamId, targetId: s.targetId, enabled: true, installedAndAuthorized: false })).rejects.toThrow("CAPTURE_INSTALLATION_REQUIRED");
  });
  it("rejects foreign report/target IDs before returning child data or writing", async () => {
    const s = await setup();
    const otherTeam = await s.owner.mutation(api.teams.create, { name: "Other synthetic team" });
    await expect(s.owner.query(api.captures.context, { teamId: otherTeam, reportId: s.reportId })).rejects.toThrow("NOT_FOUND");
    await expect(s.owner.mutation(api.captures.save, { ...s.args, teamId: otherTeam })).rejects.toThrow("NOT_FOUND");
    await expect(s.owner.mutation(api.captures.configureTarget, { teamId: otherTeam, targetId: s.targetId, enabled: true, installedAndAuthorized: true })).rejects.toThrow("NOT_FOUND");
  });
  it("fails closed until target capture is enabled and rechecks target availability and consent on save", async () => {
    const s = await setup();
    expect((await s.developer.query(api.captures.context, { teamId: s.teamId, reportId: s.reportId })).canCapture).toBe(false);
    await expect(s.developer.mutation(api.captures.save, s.args)).rejects.toThrow("CAPTURE_DISABLED");
    await s.enable();
    await expect(s.developer.mutation(api.captures.save, { ...s.args, consentedToCapture: false })).rejects.toThrow("CAPTURE_CONSENT_REQUIRED");
    await s.owner.mutation(api.targets.setEnabled, { targetId: s.targetId, enabled: false });
    await expect(s.developer.mutation(api.captures.save, s.args)).rejects.toThrow("CAPTURE_DISABLED");
  });
  it("rechecks membership and target/report relationships after local capture", async () => {
    const s = await setup(); await s.enable();
    await s.owner.mutation(api.teams.removeMember, { teamId: s.teamId, subject: "user_developer" });
    await expect(s.developer.mutation(api.captures.save, s.args)).rejects.toThrow("FORBIDDEN");
  });
  it("denies forged capture origins, unreviewed steps and absent expectations", async () => {
    const s = await setup(); await s.enable();
    for (const args of [
      { ...s.args, reviewedPlan: { ...reviewedPlan, origin: "https://other.reprorelay.dev" } },
      { ...s.args, reviewedForSensitiveData: false },
      { ...s.args, reviewedPlan: { ...reviewedPlan, actions: capture.clicks } },
    ]) await expect(s.developer.mutation(api.captures.save, args)).rejects.toThrow("INVALID_CAPTURE_REVIEW");
    expect(await s.t.run((ctx) => ctx.db.query("captures").collect())).toEqual([]);
  });
  it("stores only reviewed steps in private quarantine without changing the report or creating a run", async () => {
    const s = await setup(); await s.enable();
    const before = await s.developer.query(api.reports.get, { reportId: s.reportId });
    const result = await s.developer.mutation(api.captures.save, s.args);
    const saved = await s.t.run((ctx) => ctx.db.get("captures", result.captureId));
    expect(saved?.state).toBe("quarantined");
    expect(saved?.plan?.actions).toHaveLength(2);
    expect(saved).not.toHaveProperty("capture");
    expect(saved).not.toHaveProperty("clicks");
    expect(result.expiresAt).toBe(saved!.createdAt + 7 * 24 * 60 * 60 * 1000);
    const after = await s.developer.query(api.reports.get, { reportId: s.reportId });
    expect(after.report).toEqual(before.report);
    expect(after.runs).toEqual(before.runs);
    expect(after.deletion).toEqual({ hasRuns: false, hasSessions: true });
    const events = await s.t.run((ctx) => ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", s.teamId)).collect());
    expect(events.filter((event) => event.kind === "capture.saved_private")).toHaveLength(1);
    await expect(s.developer.mutation(api.captures.save, s.args)).rejects.toThrow("CAPTURE_ALREADY_SAVED");
  });
  it("rolls back the attachment when its audit cannot commit", async () => {
    const s = await setup(); await s.enable();
    vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("synthetic audit failure"));
    await expect(s.developer.mutation(api.captures.save, s.args)).rejects.toThrow();
    expect(await s.t.run((ctx) => ctx.db.query("captures").collect())).toEqual([]);
  });
  it("binds deletion to current uploader membership or current admin authority and explicit review", async () => {
    const s = await setup(); await s.enable();
    const saved = await s.developer.mutation(api.captures.save, s.args);
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_peer", role: "developer" });
    const peer = s.t.withIdentity({ subject: "user_peer" });
    const args = { teamId: s.teamId, captureId: saved.captureId, reviewedDeletion: true };
    for (const [client, code] of [[s.t, "UNAUTHENTICATED"], [s.outsider, "FORBIDDEN"], [s.viewer, "FORBIDDEN"], [peer, "FORBIDDEN"]] as const) {
      await expect(client.mutation(api.captures.remove, args)).rejects.toThrow(code);
    }
    await expect(s.developer.mutation(api.captures.remove, { ...args, reviewedDeletion: false })).rejects.toThrow("INVALID_CAPTURE_REVIEW");
    await s.developer.mutation(api.captures.remove, args);
    const record = await s.t.run((ctx) => ctx.db.get("captures", saved.captureId));
    expect(record?.state).toBe("deleted");
    expect(record).not.toHaveProperty("plan");
    expect(record?.deletionReason).toBe("manual");
  });
  it("does not restore uploader authority to a replacement membership", async () => {
    const s = await setup(); await s.enable();
    const saved = await s.developer.mutation(api.captures.save, s.args);
    await s.owner.mutation(api.teams.removeMember, { teamId: s.teamId, subject: "user_developer" });
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_developer", role: "developer" });
    await expect(s.developer.mutation(api.captures.remove, { teamId: s.teamId, captureId: saved.captureId, reviewedDeletion: true })).rejects.toThrow("FORBIDDEN");
    await s.owner.mutation(api.captures.remove, { teamId: s.teamId, captureId: saved.captureId, reviewedDeletion: true });
  });
  it("rejects target setting drift and cross-team deletion after a capture is prepared", async () => {
    const s = await setup(); await s.enable();
    const saved = await s.developer.mutation(api.captures.save, s.args);
    const otherTeam = await s.owner.mutation(api.teams.create, { name: "Other synthetic capture team" });
    await expect(s.owner.mutation(api.captures.remove, { teamId: otherTeam, captureId: saved.captureId, reviewedDeletion: true })).rejects.toThrow("NOT_FOUND");
    await s.owner.mutation(api.captures.configureTarget, { teamId: s.teamId, targetId: s.targetId, enabled: false, installedAndAuthorized: false });
    await expect(s.developer.mutation(api.captures.save, { ...s.args, requestId: "other_capture" })).rejects.toThrow("CAPTURE_DISABLED");
  });
  it("never exposes quarantined steps through the reporter context query", async () => {
    const s = await setup(); await s.enable();
    await s.developer.mutation(api.captures.save, s.args);
    const context = await s.owner.query(api.captures.context, { teamId: s.teamId, reportId: s.reportId });
    expect(context).toMatchObject({ teamId: s.teamId, reportId: s.reportId, targetId: s.targetId, origin, canCapture: true, canConfigure: true });
    expect(context.receipts).toHaveLength(1);
    expect(context.receipts[0]).not.toHaveProperty("plan");
    expect(JSON.stringify(context)).not.toContain("menu-toggle");
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_peer", role: "developer" });
    expect((await s.t.withIdentity({ subject: "user_peer" }).query(api.captures.context, { teamId: s.teamId, reportId: s.reportId })).receipts).toEqual([]);
  });
  it("rejects captures on a terminal team and mismatched report-target relationships", async () => {
    const s = await setup(); await s.enable();
    await s.t.run((ctx) => ctx.db.patch("teams", s.teamId, { deletion: { at: Date.now(), by: "user_owner" } }));
    await expect(s.owner.mutation(api.captures.save, s.args)).rejects.toThrow("TEAM_DELETED");
    await s.t.run((ctx) => ctx.db.patch("teams", s.teamId, { deletion: undefined }));
    const otherTeam = await s.owner.mutation(api.teams.create, { name: "Other synthetic context" });
    await s.t.run((ctx) => ctx.db.patch("targets", s.targetId, { teamId: otherTeam }));
    await expect(s.owner.mutation(api.captures.save, s.args)).rejects.toThrow("NOT_FOUND");
  });
  it("blocks strict empty-team deletion when an orphan capture tombstone remains", async () => {
    const s = await setup(); await s.enable();
    const saved = await s.developer.mutation(api.captures.save, s.args);
    await s.owner.mutation(api.captures.remove, { teamId: s.teamId, captureId: saved.captureId, reviewedDeletion: true });
    await s.t.run(async (ctx) => {
      await ctx.db.delete("reports", s.reportId); await ctx.db.delete("targets", s.targetId);
      for (const subject of ["user_developer", "user_viewer"]) {
        const member = await ctx.db.query("memberships").withIndex("by_team_subject", (q) => q.eq("teamId", s.teamId).eq("subject", subject)).unique();
        if (member) await ctx.db.delete("memberships", member._id);
      }
    });
    expect((await s.owner.query(api.teams.deletionContext, { teamId: s.teamId })).blockers).toEqual(["captures"]);
  });
  it("expires only at the fixed deadline and removes the plan while retaining a minimal tombstone", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2027-01-01T08:00:00Z"));
    const s = await setup(); await s.enable();
    const saved = await s.developer.mutation(api.captures.save, s.args);
    await s.t.mutation(internal.captures.expire, { captureId: saved.captureId });
    expect((await s.t.run((ctx) => ctx.db.get("captures", saved.captureId)))?.state).toBe("quarantined");
    await s.t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(7 * 24 * 60 * 60 * 1000));
    const record = await s.t.run((ctx) => ctx.db.get("captures", saved.captureId));
    expect(record?.state).toBe("deleted");
    expect(record).not.toHaveProperty("plan");
    expect(record?.deletionReason).toBe("expired");
  });
});
