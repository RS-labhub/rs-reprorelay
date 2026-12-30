/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";
import { syntheticPng } from "../fixtures/evidence-png";

const modules = import.meta.glob("../../convex/**/*.ts");
const WEEK = 7 * 24 * 60 * 60 * 1000;
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const reviewer = t.withIdentity({ subject: "user_reviewer" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic evidence team" });
  for (const [subject, role] of [["user_developer", "developer"], ["user_reviewer", "admin"], ["user_viewer", "viewer"]] as const) {
    await owner.mutation(api.teams.setMember, { teamId, subject, role });
  }
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic bug", description: "Not real evidence." });
  const runId = await developer.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] });
  await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "completed", completedAt: Date.now(), result: { assertions: [{ step: 0, passed: false }] } }); });
  const upload = () => developer.mutation(api.evidence.upload, { teamId, runId, png: syntheticPng({ ancillary: true }) });
  return { t, owner, developer, reviewer, viewer, outsider, teamId, targetId, reportId, runId, upload };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("private evidence authorization", () => {
  it("denies anonymous, outsiders and viewers upload access despite forged role claims", async () => {
    const { t, viewer, outsider, teamId, runId } = await setup();
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [outsider, "FORBIDDEN"], [viewer, "FORBIDDEN"]] as const) {
      await expect(client.mutation(api.evidence.upload, { teamId, runId, png: syntheticPng() })).rejects.toThrow(code);
    }
  });
  it("denies anonymous and foreign-team list and byte reads", async () => {
    const { t, outsider, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.evidence.list, { teamId, runId })).rejects.toThrow(code);
      await expect(client.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow(code);
    }
    const otherTeam = await outsider.mutation(api.teams.create, { name: "Other synthetic team" });
    await expect(outsider.mutation(api.evidence.read, { teamId: otherTeam, evidenceId })).rejects.toThrow("NOT_FOUND");
    await expect(outsider.query(api.evidence.list, { teamId: otherTeam, runId })).rejects.toThrow("NOT_FOUND");
    await expect(outsider.mutation(api.evidence.upload, { teamId: otherTeam, runId, png: syntheticPng() })).rejects.toThrow("NOT_FOUND");
  });
  it("withholds quarantined bytes and metadata from other developers and viewers", async () => {
    const { t, owner, developer, viewer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    const peer = "user_peer";
    await owner.mutation(api.teams.setMember, { teamId, subject: peer, role: "developer" });
    const otherDeveloper = t.withIdentity({ subject: peer });
    await expect(otherDeveloper.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    expect((await otherDeveloper.query(api.evidence.list, { teamId, runId })).entries).toEqual([]);
    expect((await viewer.query(api.evidence.list, { teamId, runId })).entries).toEqual([]);
    await expect(viewer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    expect((await developer.mutation(api.evidence.read, { teamId, evidenceId })).state).toBe("quarantined");
    expect((await owner.mutation(api.evidence.read, { teamId, evidenceId })).state).toBe("quarantined");
  });
  it("denies self-review, viewer/developer review, missing attestations and replacement of a shared record", async () => {
    const { owner, developer, viewer, reviewer, teamId, runId } = await setup();
    const evidenceId = await owner.mutation(api.evidence.upload, { teamId, runId, png: syntheticPng() });
    const args = { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true };
    await expect(owner.mutation(api.evidence.reviewAndShare, args)).rejects.toThrow("INDEPENDENT_REVIEW_REQUIRED");
    for (const client of [developer, viewer]) await expect(client.mutation(api.evidence.reviewAndShare, args)).rejects.toThrow("FORBIDDEN");
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { ...args, reviewedForSensitiveData: false })).rejects.toThrow("EXPLICIT_REVIEW_REQUIRED");
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { ...args, shareWithTeam: false })).rejects.toThrow("EXPLICIT_REVIEW_REQUIRED");
    await reviewer.mutation(api.evidence.reviewAndShare, args);
    await expect(reviewer.mutation(api.evidence.reviewAndShare, args)).rejects.toThrow("INVALID_STATE");
  });
  it("rechecks membership and role for every byte read and mutation", async () => {
    const { owner, developer, reviewer, viewer, teamId, upload } = await setup();
    const evidenceId = await upload();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_developer", role: "viewer" });
    await expect(developer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_reviewer" });
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow("FORBIDDEN");
    await expect(viewer.mutation(api.evidence.remove, { teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    await expect(viewer.mutation(api.evidence.purgeExpired, { teamId })).rejects.toThrow("FORBIDDEN");
  });
  it("rejects foreign IDs for review and deletion even when the caller owns another team", async () => {
    const { outsider, teamId, upload } = await setup();
    const evidenceId = await upload();
    const ownTeam = await outsider.mutation(api.teams.create, { name: "Isolated owner team" });
    for (const suppliedTeam of [teamId, ownTeam]) {
      const code = suppliedTeam === teamId ? "FORBIDDEN" : "NOT_FOUND";
      await expect(outsider.mutation(api.evidence.remove, { teamId: suppliedTeam, evidenceId })).rejects.toThrow(code);
      await expect(outsider.mutation(api.evidence.reviewAndShare, { teamId: suppliedTeam, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow(code);
    }
  });
  it("denies anonymous review, deletion and retention operations", async () => {
    const { t, teamId, upload } = await setup();
    const evidenceId = await upload();
    await expect(t.mutation(api.evidence.remove, { teamId, evidenceId })).rejects.toThrow("UNAUTHENTICATED");
    await expect(t.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow("UNAUTHENTICATED");
    await expect(t.mutation(api.evidence.purgeExpired, { teamId })).rejects.toThrow("UNAUTHENTICATED");
  });
  it("derives UI hints from current membership, suppresses self-review, and binds byte responses to team/run", async () => {
    const { owner, developer, reviewer, viewer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    const own = await developer.query(api.evidence.list, { teamId, runId });
    expect(own).toMatchObject({ teamId, runId, canUpload: true });
    expect(own.entries[0]).toMatchObject({ evidenceId, canRead: true, canReview: false, canDelete: true });
    const review = await reviewer.query(api.evidence.list, { teamId, runId });
    expect(review.entries[0]).toMatchObject({ canReview: true, canDelete: true });
    expect((await viewer.query(api.evidence.list, { teamId, runId })).canUpload).toBe(false);
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_developer", role: "admin" });
    expect((await developer.query(api.evidence.list, { teamId, runId })).entries[0].canReview).toBe(false);
    expect(await reviewer.mutation(api.evidence.read, { teamId, evidenceId })).toMatchObject({ teamId, runId, evidenceId });
  });
  it("does not let peers delete evidence or a removed member retain shared-byte access", async () => {
    const { t, owner, reviewer, viewer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_peer", role: "developer" });
    await expect(t.withIdentity({ subject: "user_peer" }).mutation(api.evidence.remove, { teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    await reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true });
    await viewer.mutation(api.evidence.read, { teamId, evidenceId });
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_viewer" });
    await expect(viewer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    await expect(viewer.query(api.evidence.list, { teamId, runId })).rejects.toThrow("FORBIDDEN");
  });
});

describe("private evidence lifecycle", () => {
  it("atomically stores a bounded metadata-stripped PNG without returning storage IDs or URLs", async () => {
    const { t, developer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    const list = await developer.query(api.evidence.list, { teamId, runId });
    expect(list.entries).toHaveLength(1);
    expect(list.entries[0]).toMatchObject({ evidenceId, state: "quarantined", source: "manual", width: 1, height: 1 });
    expect(JSON.stringify(list)).not.toMatch(/storageId|https?:|DO_NOT_PUBLISH/);
    const read = await developer.mutation(api.evidence.read, { teamId, evidenceId });
    expect(new Uint8Array(read.png)).toEqual(new Uint8Array(syntheticPng()));
    expect(read).not.toHaveProperty("storageId");
    const events = await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team_entity_at", (q) => q.eq("teamId", teamId).eq("entityId", evidenceId)).collect());
    expect(events.map((event) => event.kind)).toEqual(["evidence.uploaded", "evidence.read"]);
  });
  it("shares only the independently reviewed replacement, deletes the original and preserves the deadline", async () => {
    const { t, reviewer, viewer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    const before = await t.run(async (ctx) => ctx.db.get("evidence", evidenceId));
    const replacement = syntheticPng({ pixel: [255, 255, 255] });
    await reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng({ ancillary: true, pixel: [255, 255, 255] }), reviewedForSensitiveData: true, shareWithTeam: true });
    const after = await t.run(async (ctx) => ctx.db.get("evidence", evidenceId));
    expect(after?.expiresAt).toBe(before?.expiresAt);
    expect(after?.storageId).not.toBe(before?.storageId);
    expect(await t.run(async (ctx) => ctx.storage.get(before!.storageId!))).toBeNull();
    expect((await viewer.query(api.evidence.list, { teamId, runId })).entries[0].state).toBe("shared");
    const bytes = await viewer.mutation(api.evidence.read, { teamId, evidenceId });
    expect(new Uint8Array(bytes.png)).toEqual(new Uint8Array(replacement));
    expect(new Uint8Array(bytes.png)).not.toEqual(new Uint8Array(syntheticPng()));
    const events = await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team_entity_at", (q) => q.eq("teamId", teamId).eq("entityId", evidenceId)).collect());
    expect(events.map((event) => event.kind)).toEqual(["evidence.uploaded", "evidence.shared", "evidence.read"]);
    expect(events[1].actor).toBe("user_reviewer");
  });
  it("blocks expired reads and review at the deadline before physical cleanup", async () => {
    const { t, developer, reviewer, teamId, upload } = await setup();
    const evidenceId = await upload();
    const record = await t.run(async (ctx) => ctx.db.get("evidence", evidenceId));
    vi.useFakeTimers(); vi.setSystemTime(record!.expiresAt!);
    await expect(developer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("EVIDENCE_EXPIRED");
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow("EVIDENCE_EXPIRED");
  });
  it.each(["quarantined", "shared"] as const)("returns expiry-aware %s action hints without disabling authorized cleanup", async (state) => {
    const { t, developer, reviewer, viewer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    if (state === "shared") await reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true });
    const record = (await t.run(async (ctx) => ctx.db.get("evidence", evidenceId)))!;
    vi.useFakeTimers();
    // These calls exercise fresh query executions, not production subscription clock invalidation.
    for (const offset of [-1, 0, 1]) {
      vi.setSystemTime(record.expiresAt! + offset);
      const live = offset < 0;
      expect((await developer.query(api.evidence.list, { teamId, runId })).entries).toEqual([
        expect.objectContaining({ evidenceId, state, canRead: live, canReview: false, canDelete: true }),
      ]);
      expect((await reviewer.query(api.evidence.list, { teamId, runId })).entries).toEqual([
        expect.objectContaining({ evidenceId, state, canRead: live, canReview: live && state === "quarantined", canDelete: true }),
      ]);
      const viewerEntries = (await viewer.query(api.evidence.list, { teamId, runId })).entries;
      if (state === "quarantined") expect(viewerEntries).toEqual([]);
      else expect(viewerEntries).toEqual([expect.objectContaining({ evidenceId, canRead: live, canReview: false, canDelete: false })]);
    }
    expect(await t.run(async (ctx) => ctx.db.get("evidence", evidenceId))).toEqual(record);
    expect(await t.run(async (ctx) => ctx.storage.get(record.storageId!).then((blob) => blob !== null))).toBe(true);
    await developer.mutation(api.evidence.remove, { teamId, evidenceId });
    expect((await reviewer.query(api.evidence.list, { teamId, runId })).entries).toEqual([
      expect.objectContaining({ evidenceId, state: "deleted", canRead: false, canReview: false, canDelete: false }),
    ]);
  });
  it.each(["expiresAt", "storageId"] as const)("withholds read/review hints when %s is missing while preserving authorized deletion", async (field) => {
    const { t, developer, reviewer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    await t.run(async (ctx) => { await ctx.db.patch("evidence", evidenceId, { [field]: undefined }); });
    expect((await reviewer.query(api.evidence.list, { teamId, runId })).entries).toEqual([
      expect.objectContaining({ evidenceId, state: "quarantined", canRead: false, canReview: false, canDelete: true }),
    ]);
    await expect(developer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow(field === "expiresAt" ? "EVIDENCE_EXPIRED" : "NOT_FOUND");
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow(field === "expiresAt" ? "EVIDENCE_EXPIRED" : "NOT_FOUND");
    await reviewer.mutation(api.evidence.remove, { teamId, evidenceId });
  });
  it("deletes bytes with a minimal tombstone and audit record, never resurrecting deleted evidence", async () => {
    const { t, developer, teamId, upload } = await setup();
    const evidenceId = await upload();
    const before = await t.run(async (ctx) => ctx.db.get("evidence", evidenceId));
    await developer.mutation(api.evidence.remove, { teamId, evidenceId });
    const after = await t.run(async (ctx) => ctx.db.get("evidence", evidenceId));
    expect(after).toMatchObject({ state: "deleted", deletionReason: "manual" });
    for (const field of ["storageId", "expiresAt", "width", "height", "byteLength"]) expect(after).not.toHaveProperty(field);
    expect(await t.run(async (ctx) => ctx.storage.get(before!.storageId!))).toBeNull();
    const events = await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team_entity_at", (q) => q.eq("teamId", teamId).eq("entityId", evidenceId)).collect());
    expect(events.map((event) => event.kind)).toEqual(["evidence.uploaded", "evidence.deleted"]);
    await expect(developer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("NOT_FOUND");
    await expect(developer.mutation(api.evidence.remove, { teamId, evidenceId })).rejects.toThrow("INVALID_STATE");
  });
  it("purges at most 20 expired records in the authorized team and makes explicit progress", async () => {
    const { t, reviewer, outsider, teamId, upload } = await setup();
    const evidenceId = await upload();
    const otherTeam = await outsider.mutation(api.teams.create, { name: "Other retention team" });
    await t.run(async (ctx) => {
      const record = (await ctx.db.get("evidence", evidenceId))!;
      for (let i = 0; i < 22; i++) {
        const storageId = await ctx.storage.store(new Blob([syntheticPng()], { type: "image/png" }));
        await ctx.db.insert("evidence", { teamId: i === 21 ? otherTeam : teamId, runId: record.runId, uploadedBy: "user_developer", source: "manual", state: "quarantined", storageId, expiresAt: Date.now() - 1, byteLength: 69, width: 1, height: 1 });
      }
    });
    expect(await reviewer.mutation(api.evidence.purgeExpired, { teamId })).toEqual({ deleted: 20, hasMore: true });
    expect(await reviewer.mutation(api.evidence.purgeExpired, { teamId })).toEqual({ deleted: 1, hasMore: false });
    const foreign = await t.run(async (ctx) => ctx.db.query("evidence").withIndex("by_team_expiry", (q) => q.eq("teamId", otherTeam)).collect());
    expect(foreign[0].state).toBe("quarantined");
  });
  it("rejects nonterminal or foreign/invalid run context without storing files", async () => {
    const { t, developer, teamId, runId, targetId, upload } = await setup();
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "running" }); });
    await expect(upload()).rejects.toThrow("TERMINAL_RUN_REQUIRED");
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "failed" }); await ctx.db.patch("targets", targetId, { origin: "https://different.reprorelay.dev" }); });
    await expect(upload()).rejects.toThrow("INVALID_RUN_CONTEXT");
    await expect(developer.query(api.evidence.list, { teamId, runId })).rejects.toThrow("INVALID_RUN_CONTEXT");
    expect(await t.run(async (ctx) => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it("bounds each run's lifetime upload slots, including tombstones", async () => {
    const { developer, teamId, runId, upload } = await setup();
    for (let i = 0; i < 20; i++) {
      const evidenceId = await upload();
      await developer.mutation(api.evidence.remove, { teamId, evidenceId });
    }
    await expect(developer.mutation(api.evidence.upload, { teamId, runId, png: syntheticPng() })).rejects.toThrow("EVIDENCE_LIMIT");
  });
  it("invalid upload and replacement leave file state unchanged", async () => {
    const { t, reviewer, teamId, runId, upload, developer } = await setup();
    await expect(developer.mutation(api.evidence.upload, { teamId, runId, png: new ArrayBuffer(1) })).rejects.toThrow("INVALID_EVIDENCE_PNG");
    const evidenceId = await upload();
    const before = await t.run(async (ctx) => ctx.db.get("evidence", evidenceId));
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: new ArrayBuffer(1), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow("INVALID_EVIDENCE_PNG");
    expect(await t.run(async (ctx) => ctx.db.get("evidence", evidenceId))).toEqual(before);
  });
  it("uses a fixed seven-day initial deadline", async () => {
    const { t, upload } = await setup();
    const start = Date.now();
    const id = await upload();
    const record = await t.run(async (ctx) => ctx.db.get("evidence", id));
    expect(record!.expiresAt! - start).toBeGreaterThanOrEqual(WEEK);
    expect(record!.expiresAt! - Date.now()).toBeLessThanOrEqual(WEEK);
  });
  it("retains historical failed-run evidence when a target is disabled without changing run observations", async () => {
    const { t, owner, developer, teamId, targetId, runId } = await setup();
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "failed", failureCode: "cleanup_failed" }); });
    const before = await t.run(async (ctx) => ctx.db.get("runs", runId));
    const evidenceId = await developer.mutation(api.evidence.upload, { teamId, runId, png: syntheticPng() });
    await developer.mutation(api.evidence.read, { teamId, evidenceId });
    expect(await t.run(async (ctx) => ctx.db.get("runs", runId))).toEqual(before);
  });
  it("withholds bytes after report/run context corruption while still allowing authorized deletion", async () => {
    const { t, reviewer, outsider, developer, teamId, reportId, upload } = await setup();
    const evidenceId = await upload();
    const otherTeam = await outsider.mutation(api.teams.create, { name: "Foreign report context" });
    await t.run(async (ctx) => { await ctx.db.patch("reports", reportId, { teamId: otherTeam }); });
    await expect(developer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("INVALID_RUN_CONTEXT");
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow("INVALID_RUN_CONTEXT");
    await reviewer.mutation(api.evidence.remove, { teamId, evidenceId });
    expect((await t.run(async (ctx) => ctx.db.get("evidence", evidenceId)))?.state).toBe("deleted");
  });
  it("fails closed if the stored file is missing or its metadata disagrees", async () => {
    const { t, developer, reviewer, teamId, upload } = await setup();
    const evidenceId = await upload();
    const record = (await t.run(async (ctx) => ctx.db.get("evidence", evidenceId)))!;
    await t.run(async (ctx) => { await ctx.db.patch("evidence", evidenceId, { byteLength: 1 }); });
    await expect(developer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("EVIDENCE_UNAVAILABLE");
    await t.run(async (ctx) => { await ctx.db.patch("evidence", evidenceId, { byteLength: record.byteLength }); await ctx.storage.delete(record.storageId!); });
    await expect(developer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("EVIDENCE_UNAVAILABLE");
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow("EVIDENCE_UNAVAILABLE");
    await developer.mutation(api.evidence.remove, { teamId, evidenceId });
    expect((await t.run(async (ctx) => ctx.db.get("evidence", evidenceId)))?.state).toBe("deleted");
  });
  it("does not extend retention when shared and expires shared reads at the same deadline", async () => {
    const { t, reviewer, viewer, teamId, upload } = await setup();
    const evidenceId = await upload();
    const original = (await t.run(async (ctx) => ctx.db.get("evidence", evidenceId)))!;
    vi.useFakeTimers(); vi.setSystemTime(original.expiresAt! - 1000);
    await reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng(), reviewedForSensitiveData: true, shareWithTeam: true });
    await viewer.mutation(api.evidence.read, { teamId, evidenceId });
    vi.setSystemTime(original.expiresAt!);
    await expect(viewer.mutation(api.evidence.read, { teamId, evidenceId })).rejects.toThrow("EVIDENCE_EXPIRED");
    expect(await reviewer.mutation(api.evidence.purgeExpired, { teamId })).toEqual({ deleted: 1, hasMore: false });
    const record = (await t.run(async (ctx) => ctx.db.get("evidence", evidenceId)))!;
    expect(record.deletionReason).toBe("expired");
    expect(record.storageId).toBeUndefined();
  });
  it("bounds metadata windows and discloses truncation for out-of-contract historical rows", async () => {
    const { t, developer, teamId, runId, upload } = await setup();
    const evidenceId = await upload();
    await t.run(async (ctx) => {
      const { _id, _creationTime, ...record } = (await ctx.db.get("evidence", evidenceId))!;
      void _id; void _creationTime;
      for (let i = 0; i < 21; i++) await ctx.db.insert("evidence", { ...record, storageId: undefined });
    });
    const result = await developer.query(api.evidence.list, { teamId, runId });
    expect(result.entries).toHaveLength(20);
    expect(result.hasMore).toBe(true);
  });
  it("rolls back stored bytes and metadata when the audit write fails", async () => {
    const { t, teamId, runId, upload } = await setup();
    const spy = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(upload()).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    spy.mockRestore();
    expect(await t.run(async (ctx) => ctx.db.query("evidence").withIndex("by_team_run", (q) => q.eq("teamId", teamId).eq("runId", runId)).collect())).toEqual([]);
    expect(await t.run(async (ctx) => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
});
