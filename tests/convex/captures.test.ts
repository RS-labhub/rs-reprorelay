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
    expect(await s.developer.query(api.reports.get, { reportId: s.reportId })).toEqual(before);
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
