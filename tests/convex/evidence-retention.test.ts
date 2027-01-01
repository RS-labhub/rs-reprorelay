/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";
import { syntheticPng } from "../fixtures/evidence-png";

const modules = import.meta.glob("../../convex/**/*.ts");
const WEEK = 7 * 24 * 60 * 60 * 1000;
async function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_retentionowner" });
  const reviewer = t.withIdentity({ subject: "user_retentionreviewer" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic retention team" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_retentionreviewer", role: "admin" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await owner.mutation(api.reports.create, { teamId, targetId, title: "Synthetic retention", description: "No real screenshot." });
  const runId = await owner.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="heading"]', expected: "Fixture" }] });
  await t.run(async ctx => { await ctx.db.patch("runs", runId, { status: "completed", completedAt: Date.now(), result: { assertions: [{ step: 0, passed: true }] } }); });
  const upload = () => owner.mutation(api.evidence.upload, { teamId, runId, png: syntheticPng() });
  const evidenceId = await upload();
  const record = (await t.run(ctx => ctx.db.get("evidence", evidenceId)))!;
  const sweep = async () => {
    const evidence = await t.mutation(internal.evidenceRetention.purge, {});
    const files = await t.mutation(internal.evidenceRetention.purgeFiles, {});
    return { expired: evidence.expired + files.expired, orphaned: evidence.orphaned + files.orphaned, blocked: evidence.blocked + files.blocked, hasMore: evidence.hasMore || files.hasMore };
  };
  return { t, owner, reviewer, teamId, runId, reportId, targetId, evidenceId, record, upload, sweep };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("scheduled screenshot retention", () => {
  it("registers a recurring internal-only mutation with no client-selected scope or deadline", async () => {
    const { purge, purgeFiles } = await import("../../convex/evidenceRetention");
    const { default: crons } = await import("../../convex/crons");
    expect(purge).toHaveProperty("isInternal", true);
    expect(purge).toHaveProperty("isMutation", true);
    expect(purge).not.toHaveProperty("isPublic", true);
    expect(purgeFiles).toHaveProperty("isInternal", true);
    expect(purgeFiles).toHaveProperty("isMutation", true);
    expect(purgeFiles).not.toHaveProperty("isPublic", true);
    const serialized = crons as unknown as { export(): string };
    expect(JSON.parse(serialized.export())).toEqual({
      "expire private screenshots": { name: "evidenceRetention:purge", args: [{}], schedule: { type: "interval", minutes: 15 } },
      "expire owned screenshot files": { name: "evidenceRetention:purgeFiles", args: [{}], schedule: { type: "interval", minutes: 15 } },
    });
    const { t, teamId } = await setup();
    // convex-test can invoke internal functions; runtime visibility is checked above.
    await expect(t.mutation(internal.evidenceRetention.purge, { teamId } as never)).rejects.toThrow();
    await expect(t.mutation(internal.evidenceRetention.purgeFiles, { teamId } as never)).rejects.toThrow();
  });

  it.each(["quarantined", "shared"] as const)("physically deletes %s content at its unchanged deadline and is idempotent", async state => {
    const { t, reviewer, teamId, evidenceId, record, sweep } = await setup();
    if (state === "shared") await reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng({ pixel: [0, 0, 0] }), reviewedForSensitiveData: true, shareWithTeam: true });
    const current = (await t.run(ctx => ctx.db.get("evidence", evidenceId)))!;
    vi.setSystemTime(record.expiresAt! - 1);
    expect(await sweep()).toEqual({ expired: 0, orphaned: 0, blocked: 0, hasMore: false });
    expect(await t.run(async ctx => (await ctx.storage.get(current.storageId!)) !== null)).toBe(true);
    vi.setSystemTime(record.expiresAt!);
    expect(await sweep()).toEqual({ expired: 1, orphaned: 0, blocked: 0, hasMore: false });
    expect(await t.run(ctx => ctx.storage.get(current.storageId!))).toBeNull();
    const tombstone = (await t.run(ctx => ctx.db.get("evidence", evidenceId)))!;
    expect(tombstone).toMatchObject({ state: "deleted", deletionReason: "expired", deletedAt: record.expiresAt });
    for (const field of ["storageId", "expiresAt", "width", "height", "byteLength", "artifactDigest"]) expect(tombstone).not.toHaveProperty(field);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toEqual([]);
    expect(await sweep()).toEqual({ expired: 0, orphaned: 0, blocked: 0, hasMore: false });
    expect(await t.run(ctx => ctx.db.query("events").withIndex("by_team_kind_at", q => q.eq("teamId", teamId).eq("kind", "evidence.expired")).collect())).toEqual([
      expect.objectContaining({ actor: "system:evidence-retention", entityId: evidenceId }),
    ]);
  });

  it("cleans multiple teams and broken historical context without changing or retrying runs", async () => {
    const { t, teamId, runId, reportId, targetId, evidenceId, record, sweep } = await setup();
    const foreignTeam = await t.withIdentity({ subject: "user_retention_other" }).mutation(api.teams.create, { name: "Other synthetic team" });
    const before = await t.run(ctx => ctx.db.get("runs", runId));
    await t.run(async ctx => {
      await ctx.db.delete("reports", reportId);
      await ctx.db.delete("targets", targetId);
      await ctx.db.delete("teams", teamId);
      await ctx.db.insert("evidence", { teamId: foreignTeam, runId, uploadedBy: "user_retention_other", source: "manual", state: "quarantined", storageId: await ctx.storage.store(new Blob([syntheticPng()])), expiresAt: record.expiresAt });
    });
    vi.setSystemTime(record.expiresAt!);
    expect((await sweep()).expired).toBe(2);
    expect((await t.run(ctx => ctx.db.get("evidence", evidenceId)))?.state).toBe("deleted");
    expect(await t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
    expect(await t.run(ctx => ctx.db.get("runs", runId))).toEqual(before);
  });

  it("bounds legacy expiry batches and advances past tombstones on later ticks", async () => {
    const { t, teamId, runId, evidenceId, record, sweep } = await setup();
    await t.run(async ctx => {
      await ctx.db.patch("evidence", evidenceId, { expiresAt: Date.now() + WEEK * 2 });
      for (let i = 0; i < 45; i++) await ctx.db.insert("evidence", {
        teamId, runId, uploadedBy: "user_legacy", source: "manual", state: i % 2 ? "shared" : "quarantined",
        storageId: await ctx.storage.store(new Blob([syntheticPng()])), expiresAt: Date.now() - 1,
      });
    });
    expect(await sweep()).toEqual({ expired: 20, orphaned: 0, blocked: 0, hasMore: true });
    expect(await sweep()).toEqual({ expired: 20, orphaned: 0, blocked: 0, hasMore: true });
    expect(await sweep()).toEqual({ expired: 5, orphaned: 0, blocked: 0, hasMore: false });
    expect(await t.run(async ctx => (await ctx.storage.get(record.storageId!)) !== null)).toBe(true);
  });

  it("tracks new blobs transactionally and replaces their ownership record without extending retention", async () => {
    const { t, owner, reviewer, teamId, evidenceId, record } = await setup();
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toEqual([
      expect.objectContaining({ teamId, evidenceId, storageId: record.storageId, expiresAt: record.expiresAt }),
    ]);
    await reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng({ pixel: [0, 0, 0] }), reviewedForSensitiveData: true, shareWithTeam: true });
    const replacement = (await t.run(ctx => ctx.db.get("evidence", evidenceId)))!;
    expect(replacement.storageId).not.toBe(record.storageId);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toEqual([
      expect.objectContaining({ storageId: replacement.storageId, expiresAt: record.expiresAt }),
    ]);
    await owner.mutation(api.evidence.remove, { teamId, evidenceId });
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toEqual([]);
  });

  it("removes only expired, proven-owned orphans and preserves unidentified storage", async () => {
    const { t, evidenceId, record, sweep } = await setup();
    const unknownId = await t.run(async ctx => {
      await ctx.db.delete("evidence", evidenceId);
      return ctx.storage.store(new Blob([syntheticPng()], { type: "image/png" }));
    });
    vi.setSystemTime(record.expiresAt! - 1);
    expect((await sweep()).orphaned).toBe(0);
    vi.setSystemTime(record.expiresAt!);
    expect(await sweep()).toEqual({ expired: 0, orphaned: 1, blocked: 0, hasMore: false });
    expect(await t.run(ctx => ctx.storage.get(record.storageId!))).toBeNull();
    expect(await t.run(async ctx => (await ctx.storage.get(unknownId)) !== null)).toBe(true);
    expect(await t.run(ctx => ctx.db.query("events").collect())).toContainEqual(expect.objectContaining({ kind: "evidence.orphan_deleted", entityId: evidenceId, actor: "system:evidence-retention" }));
  });

  it("deletes an abandoned tracked original while preserving the current replacement", async () => {
    const { t, evidenceId, record, sweep } = await setup();
    const replacementId = await t.run(async ctx => {
      const storageId = await ctx.storage.store(new Blob([syntheticPng()]));
      await ctx.db.patch("evidence", evidenceId, { storageId, expiresAt: Date.now() + WEEK * 2 });
      return storageId;
    });
    vi.setSystemTime(record.expiresAt!);
    expect((await sweep()).orphaned).toBe(1);
    expect(await t.run(ctx => ctx.storage.get(record.storageId!))).toBeNull();
    expect(await t.run(async ctx => (await ctx.storage.get(replacementId)) !== null)).toBe(true);
    expect((await t.run(ctx => ctx.db.get("evidence", evidenceId)))?.state).toBe("quarantined");
  });

  it.each([undefined, 1e15])("uses the tracked original deadline when evidence expiry is missing or extended (%s)", async expiresAt => {
    const { t, evidenceId, record, sweep } = await setup();
    await t.run(async ctx => { await ctx.db.patch("evidence", evidenceId, { expiresAt }); });
    vi.setSystemTime(record.expiresAt!);
    expect((await sweep()).expired).toBe(1);
    expect(await t.run(ctx => ctx.storage.get(record.storageId!))).toBeNull();
  });

  it("does not erase an unexpected reference in another team", async () => {
    const { t, teamId, evidenceId, record, sweep } = await setup();
    const foreignTeam = await t.withIdentity({ subject: "user_reference_owner" }).mutation(api.teams.create, { name: "Reference conflict team" });
    await t.run(async ctx => { await ctx.db.patch("evidence", evidenceId, { teamId: foreignTeam, expiresAt: Date.now() + WEEK * 2 }); });
    vi.setSystemTime(record.expiresAt!);
    expect(await sweep()).toEqual({ expired: 0, orphaned: 0, blocked: 1, hasMore: true });
    expect(await t.run(async ctx => (await ctx.storage.get(record.storageId!)) !== null)).toBe(true);
    expect(await t.run(ctx => ctx.db.query("events").withIndex("by_team_kind_at", q => q.eq("teamId", teamId).eq("kind", "evidence.orphan_deleted")).collect())).toEqual([]);
  });

  it("reconciles already-missing bytes", async () => {
    const { t, evidenceId, record, sweep } = await setup();
    await t.run(async ctx => { await ctx.storage.delete(record.storageId!); });
    vi.setSystemTime(record.expiresAt!);
    expect((await sweep()).expired).toBe(1);
    expect((await t.run(ctx => ctx.db.get("evidence", evidenceId)))?.state).toBe("deleted");
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toEqual([]);
  });

  it("rolls back physical deletion, metadata, ownership and audits when the expiry audit fails", async () => {
    const { t, evidenceId, record, sweep } = await setup();
    vi.setSystemTime(record.expiresAt!);
    const fail = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_RETENTION_FAILURE"));
    await expect(sweep()).rejects.toThrow("SYNTHETIC_RETENTION_FAILURE");
    fail.mockRestore();
    expect(await t.run(ctx => ctx.db.get("evidence", evidenceId))).toEqual(record);
    expect(await t.run(async ctx => (await ctx.storage.get(record.storageId!)) !== null)).toBe(true);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toHaveLength(1);
    expect((await sweep()).expired).toBe(1);
  });

  it("rolls back orphan deletion when its audit fails and succeeds on the next tick", async () => {
    const { t, evidenceId, record, sweep } = await setup();
    await t.run(async ctx => { await ctx.db.delete("evidence", evidenceId); });
    vi.setSystemTime(record.expiresAt!);
    const fail = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_ORPHAN_FAILURE"));
    await expect(sweep()).rejects.toThrow("SYNTHETIC_ORPHAN_FAILURE");
    fail.mockRestore();
    expect(await t.run(async ctx => (await ctx.storage.get(record.storageId!)) !== null)).toBe(true);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toHaveLength(1);
    expect((await sweep()).orphaned).toBe(1);
  });

  it("bounds owned-orphan cleanup and advances on the next tick", async () => {
    const { t, teamId, evidenceId, record, sweep } = await setup();
    await t.run(async ctx => {
      await ctx.db.delete("evidence", evidenceId);
      for (let i = 0; i < 24; i++) await ctx.db.insert("evidenceFiles", {
        teamId, evidenceId, storageId: await ctx.storage.store(new Blob([syntheticPng()])), expiresAt: record.expiresAt!,
      });
    });
    vi.setSystemTime(record.expiresAt!);
    expect(await sweep()).toEqual({ expired: 0, orphaned: 20, blocked: 0, hasMore: true });
    expect(await sweep()).toEqual({ expired: 0, orphaned: 5, blocked: 0, hasMore: false });
    expect(await t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });

  it("preserves the original deletion reason and time while removing residual tombstone content", async () => {
    const { t, evidenceId, record, sweep } = await setup();
    const deletedAt = Date.now();
    await t.run(async ctx => { await ctx.db.patch("evidence", evidenceId, { state: "deleted", expiresAt: undefined, deletedAt, deletionReason: "manual" }); });
    vi.setSystemTime(record.expiresAt!);
    expect((await sweep()).orphaned).toBe(1);
    expect(await t.run(ctx => ctx.db.get("evidence", evidenceId))).toMatchObject({ state: "deleted", deletedAt, deletionReason: "manual" });
    expect(await t.run(ctx => ctx.storage.get(record.storageId!))).toBeNull();
  });

  it("protects multiply-referenced bytes from scheduled and explicit deletion", async () => {
    const { t, owner, teamId, runId, record, sweep, evidenceId } = await setup();
    await t.run(async ctx => {
      await ctx.db.insert("evidence", { teamId, runId, uploadedBy: "user_legacy", source: "manual", state: "quarantined", storageId: record.storageId, expiresAt: Date.now() + WEEK * 2 });
    });
    vi.setSystemTime(record.expiresAt!);
    const result = await sweep();
    expect(result).toMatchObject({ expired: 0, orphaned: 0, hasMore: true });
    expect(result.blocked).toBeGreaterThan(0);
    await expect(owner.mutation(api.evidence.remove, { teamId, evidenceId })).rejects.toThrow("EVIDENCE_STORAGE_CONFLICT");
    expect(await t.run(async ctx => (await ctx.storage.get(record.storageId!)) !== null)).toBe(true);
  });

  it("rolls back a partially processed batch when physical storage deletion fails", async () => {
    const { t, record, upload, sweep } = await setup();
    await upload();
    vi.setSystemTime(record.expiresAt!);
    const { purgeScreenshots } = await import("../../convex/evidenceRetention");
    let calls = 0;
    await expect(t.run(ctx => purgeScreenshots({ ...ctx, storage: {
      ...ctx.storage,
      delete: async (id: Id<"_storage">) => {
        if (++calls === 2) throw new Error("SYNTHETIC_STORAGE_DELETE_FAILURE");
        await ctx.storage.delete(id);
      },
    } }))).rejects.toThrow("SYNTHETIC_STORAGE_DELETE_FAILURE");
    expect(calls).toBe(2);
    expect(await t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(2);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toHaveLength(2);
    expect((await t.run(ctx => ctx.db.query("evidence").collect())).every(row => row.state === "quarantined")).toBe(true);
    expect((await sweep()).expired).toBe(2);
  });

  it("rolls back upload and replacement ownership records when their audits fail", async () => {
    const { t, reviewer, teamId, evidenceId, record, upload } = await setup();
    const fail = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_FILE_TRACKING_FAILURE"));
    await expect(upload()).rejects.toThrow("SYNTHETIC_FILE_TRACKING_FAILURE");
    await expect(reviewer.mutation(api.evidence.reviewAndShare, { teamId, evidenceId, redactedPng: syntheticPng({ pixel: [0, 0, 0] }), reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow("SYNTHETIC_FILE_TRACKING_FAILURE");
    fail.mockRestore();
    expect(await t.run(ctx => ctx.db.get("evidence", evidenceId))).toEqual(record);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toEqual([
      expect.objectContaining({ evidenceId, storageId: record.storageId, expiresAt: record.expiresAt }),
    ]);
    expect(await t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(1);
  });

  it.each(["evidence", "files"] as const)("makes bounded progress beyond a full blocked %s batch", async kind => {
    const { t, teamId, runId, evidenceId, sweep } = await setup();
    const validStorageId = await t.run(async ctx => {
      const foreignTeam = await ctx.db.insert("teams", { name: "Synthetic conflicting owner", createdBy: "user_conflict" });
      for (let i = 0; i < 20; i++) {
        const storageId = await ctx.storage.store(new Blob([syntheticPng()]));
        const id = await ctx.db.insert("evidence", { teamId: foreignTeam, runId, uploadedBy: "user_conflict", source: "manual", state: "quarantined", storageId, expiresAt: Date.now() + (kind === "files" ? WEEK : -1) });
        await ctx.db.insert("evidenceFiles", { teamId, evidenceId: id, storageId, expiresAt: Date.now() - 1 });
      }
      const storageId = await ctx.storage.store(new Blob([syntheticPng()]));
      if (kind === "files") await ctx.db.insert("evidenceFiles", { teamId, evidenceId, storageId, expiresAt: Date.now() - 1 });
      else await ctx.db.insert("evidence", { teamId, runId, uploadedBy: "user_legacy", source: "manual", state: "quarantined", storageId, expiresAt: Date.now() - 1 });
      return storageId;
    });
    expect((await sweep()).blocked).toBeGreaterThan(0);
    const second = await sweep();
    expect(second[kind === "files" ? "orphaned" : "expired"]).toBe(1);
    expect(await t.run(ctx => ctx.storage.get(validStorageId))).toBeNull();
    expect(await t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(21);
  });

  it.each([true, false])("preserves ambiguously owned files when ownership rows are duplicated (referenced: %s)", async referenced => {
    const { t, teamId, evidenceId, record, sweep } = await setup();
    await t.run(async ctx => {
      await ctx.db.insert("evidenceFiles", { teamId, evidenceId, storageId: record.storageId!, expiresAt: record.expiresAt! });
      if (!referenced) await ctx.db.delete("evidence", evidenceId);
    });
    vi.setSystemTime(record.expiresAt!);
    const result = await sweep();
    expect(result).toMatchObject({ expired: 0, orphaned: 0, hasMore: true });
    expect(result.blocked).toBeGreaterThan(0);
    expect(await t.run(async ctx => (await ctx.storage.get(record.storageId!)) !== null)).toBe(true);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toHaveLength(2);
  });

  it("keeps newly due rows reachable while advancing through an older batch window", async () => {
    const { t, teamId, runId, sweep } = await setup();
    await t.run(async ctx => {
      for (let i = 0; i < 45; i++) await ctx.db.insert("evidence", { teamId, runId, uploadedBy: "user_legacy", source: "manual", state: "quarantined", expiresAt: Date.now() - 1 });
      await ctx.db.insert("evidence", { teamId, runId, uploadedBy: "user_legacy", source: "manual", state: "quarantined", expiresAt: Date.now() + 1 });
    });
    expect((await sweep()).expired).toBe(20);
    vi.setSystemTime(Date.now() + 100);
    expect((await sweep()).expired).toBe(20);
    expect((await sweep()).expired).toBe(5);
    expect((await sweep()).expired).toBe(1);
    expect((await sweep()).hasMore).toBe(false);
  });

  it("resets future-dated scan state without deleting fresh content", async () => {
    const { t, teamId, runId, record, sweep } = await setup();
    const start = Date.now();
    await t.run(async ctx => {
      for (let i = 0; i < 25; i++) await ctx.db.insert("evidence", { teamId, runId, uploadedBy: "user_legacy", source: "manual", state: "quarantined", expiresAt: start - 1 });
    });
    expect((await sweep()).expired).toBe(20);
    await t.run(async ctx => {
      const state = (await ctx.db.query("evidenceRetentionCursors").withIndex("by_kind", q => q.eq("kind", "evidence")).unique())!;
      await ctx.db.patch("evidenceRetentionCursors", state._id, { cutoff: start + WEEK });
      const remaining = await ctx.db.query("evidence").withIndex("by_expiry", q => q.gt("expiresAt", 0).lte("expiresAt", start)).collect();
      for (const record of remaining) await ctx.db.patch("evidence", record._id, { expiresAt: start + WEEK });
    });
    expect((await sweep()).expired).toBe(0);
    vi.setSystemTime(record.expiresAt!);
    expect((await sweep()).expired).toBe(6);
  });

  it("counts residual deleted content as an orphan while preserving its original tombstone", async () => {
    const { t, evidenceId, sweep } = await setup();
    const deletedAt = Date.now() - 1000;
    await t.run(async ctx => { await ctx.db.patch("evidence", evidenceId, { state: "deleted", expiresAt: Date.now() - 1, deletedAt, deletionReason: "manual" }); });
    expect(await sweep()).toEqual({ expired: 0, orphaned: 1, blocked: 0, hasMore: false });
    expect(await t.run(ctx => ctx.db.get("evidence", evidenceId))).toMatchObject({ deletedAt, deletionReason: "manual" });
  });

  it("records a fresh expiry time and reason for live content with inconsistent old deletion metadata", async () => {
    const { t, evidenceId, record, sweep } = await setup();
    await t.run(async ctx => { await ctx.db.patch("evidence", evidenceId, { deletedAt: Date.now() - 1000, deletionReason: "manual" }); });
    vi.setSystemTime(record.expiresAt!);
    expect((await sweep()).expired).toBe(1);
    expect(await t.run(ctx => ctx.db.get("evidence", evidenceId))).toMatchObject({ deletedAt: record.expiresAt, deletionReason: "expired" });
  });

  it("handles concurrent maintenance invocations without duplicate deletion audits", async () => {
    const { t, teamId, record, sweep } = await setup();
    vi.setSystemTime(record.expiresAt!);
    const results = await Promise.all([sweep(), sweep()]);
    expect(results.reduce((count, result) => count + result.expired, 0)).toBe(1);
    expect(await t.run(ctx => ctx.db.query("events").withIndex("by_team_kind_at", q => q.eq("teamId", teamId).eq("kind", "evidence.expired")).collect())).toHaveLength(1);
  });

  it("allows the owned-file cron to run before the evidence cron without duplicate disposal", async () => {
    const { t, record } = await setup();
    vi.setSystemTime(record.expiresAt!);
    expect(await t.mutation(internal.evidenceRetention.purgeFiles, {})).toEqual({ expired: 1, orphaned: 0, blocked: 0, hasMore: false });
    expect(await t.mutation(internal.evidenceRetention.purge, {})).toEqual({ expired: 0, orphaned: 0, blocked: 0, hasMore: false });
    expect(await t.run(ctx => ctx.storage.get(record.storageId!))).toBeNull();
  });

  it("keeps scan progress and earlier files intact when an orphan storage deletion fails", async () => {
    const { t, teamId, evidenceId, record } = await setup();
    await t.run(async ctx => {
      await ctx.db.delete("evidence", evidenceId);
      await ctx.db.insert("evidenceFiles", { teamId, evidenceId, storageId: await ctx.storage.store(new Blob([syntheticPng()])), expiresAt: record.expiresAt! });
    });
    vi.setSystemTime(record.expiresAt!);
    const { purgeOwnedEvidenceFiles } = await import("../../convex/evidenceRetention");
    let calls = 0;
    await expect(t.run(ctx => purgeOwnedEvidenceFiles({ ...ctx, storage: {
      ...ctx.storage,
      delete: async (id: Id<"_storage">) => {
        if (++calls === 2) throw new Error("SYNTHETIC_ORPHAN_STORAGE_FAILURE");
        await ctx.storage.delete(id);
      },
    } }))).rejects.toThrow("SYNTHETIC_ORPHAN_STORAGE_FAILURE");
    expect(await t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(2);
    expect(await t.run(ctx => ctx.db.query("evidenceFiles").collect())).toHaveLength(2);
    expect(await t.run(ctx => ctx.db.query("evidenceRetentionCursors").collect())).toEqual([]);
    expect((await t.mutation(internal.evidenceRetention.purgeFiles, {})).orphaned).toBe(2);
  });
});
