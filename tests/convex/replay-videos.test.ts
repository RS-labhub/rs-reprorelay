/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import { paddedSyntheticWebm, syntheticWebm } from "../fixtures/synthetic-webm";
import * as auth from "../../convex/lib/auth";
import { MAX_VIDEO_BYTES, VIDEO_CHUNK_BYTES, VIDEO_INGEST_MS } from "../../src/lib/domain/replay-video";

const modules = import.meta.glob("../../convex/**/*.ts");
const plan = { path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="status"]', expected: "Ready" }] };
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_videoOwner" });
  const developer = t.withIdentity({ subject: "user_videoDeveloper" });
  const viewer = t.withIdentity({ subject: "user_videoViewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_videoOutsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic video team" });
  for (const [subject, role] of [["user_videoDeveloper", "developer"], ["user_videoViewer", "viewer"]] as const) await owner.mutation(api.teams.setMember, { teamId, subject, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic video", description: "Synthetic video boundary" });
  const request = { reportId, ...plan, recordVideo: true, videoSafeTarget: true };
  const runId = await developer.mutation(api.runs.request, request);
  await owner.mutation(api.runs.approve, { runId, approveVideo: true });
  return { t, owner, developer, viewer, outsider, teamId, targetId, reportId, runId, request };
}
async function ingested() {
  const s = await setup();
  await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, runId: s.runId, recordingSupported: true });
  const videoId = await s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId });
  const bytes = syntheticWebm();
  await s.developer.mutation(api.replayVideos.append, { teamId: s.teamId, videoId, index: 0, bytes });
  await s.developer.action(api.replayVideos.finish, { teamId: s.teamId, videoId });
  const key = { teamId: s.teamId, videoId };
  const entry = await s.owner.mutation(api.replayVideos.open, key);
  return { ...s, videoId, bytes, key, entry };
}
beforeEach(() => vi.stubEnv("REPRORELAY_EXECUTION_PRICE", JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: 100_000, expiresAt: Date.now() + 3_600_000 })));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("consent-bound private replay video", () => {
  it("requires separate safe-target consent and exact video approval, with recording disabled by default", async () => {
    const s = await setup();
    await expect(s.developer.mutation(api.runs.request, { ...s.request, videoSafeTarget: false })).rejects.toThrow("VIDEO_CONSENT_REQUIRED");
    const runId = await s.developer.mutation(api.runs.request, s.request);
    await expect(s.owner.mutation(api.runs.approve, { runId })).rejects.toThrow("VIDEO_APPROVAL_REQUIRED");
    expect(await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, runId: s.runId })).toBeNull();
    expect(await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, recordingSupported: true })).toBeNull();
    await expect(s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId })).rejects.toThrow("INVALID_VIDEO_RUN");
  });
  it("denies anonymous, outsider, viewer, nonclaimant, foreign IDs and forged claims before ingestion or playback", async () => {
    const s = await ingested();
    for (const [client, error] of [[s.t, "UNAUTHENTICATED"], [s.outsider, "FORBIDDEN"], [s.viewer, "FORBIDDEN"]] as const) {
      await expect(client.mutation(api.replayVideos.open, s.key)).rejects.toThrow(error);
      await expect(client.mutation(api.replayVideos.readRange, { ...s.key, digest: s.entry.digest, offset: 0, length: 8 })).rejects.toThrow(error);
      await expect(client.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId })).rejects.toThrow(error);
    }
    await expect(s.owner.mutation(api.replayVideos.append, { ...s.key, index: 1, bytes: s.bytes })).rejects.toThrow();
    const other = await s.owner.mutation(api.teams.create, { name: "Other video team" });
    await expect(s.owner.mutation(api.replayVideos.open, { ...s.key, teamId: other })).rejects.toThrow("NOT_FOUND");
    expect((await s.viewer.query(api.replayVideos.forRun, { teamId: s.teamId, runId: s.runId })).entry).toBeNull();
  });
  it("quarantines only validated WebM, never exposes storage IDs, and refuses replayed ingestion", async () => {
    const s = await ingested();
    expect(s.entry).toMatchObject({ state: "quarantined", width: 320, height: 180, durationMs: 1000, byteLength: s.bytes.byteLength });
    expect(JSON.stringify(s.entry)).not.toContain("storageId");
    await expect(s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId })).rejects.toThrow("VIDEO_ALREADY_EXISTS");
    await expect(s.developer.mutation(api.replayVideos.append, { ...s.key, index: 0, bytes: s.bytes })).rejects.toThrow();
  });
  it("requires an independent complete-clip review bound to immutable bytes, elapsed time and explicit attestations", async () => {
    const s = await ingested();
    await s.owner.mutation(api.teams.setMember, { teamId: s.teamId, subject: "user_videoDeveloper", role: "admin" });
    await expect(s.developer.mutation(api.replayVideos.beginReview, s.key)).rejects.toThrow("INDEPENDENT_REVIEW_REQUIRED");
    const share = { ...s.key, digest: s.entry.digest, reviewedEntireClip: true, reviewedForSensitiveData: true, shareWithTeam: true };
    await expect(s.owner.mutation(api.replayVideos.reviewAndShare, share)).rejects.toThrow("WHOLE_CLIP_REVIEW_REQUIRED");
    await s.owner.mutation(api.replayVideos.beginReview, s.key);
    await s.owner.mutation(api.replayVideos.readRange, { ...s.key, digest: s.entry.digest, offset: 0, length: s.bytes.byteLength });
    await expect(s.owner.mutation(api.replayVideos.reviewAndShare, share)).rejects.toThrow("WHOLE_CLIP_REVIEW_REQUIRED");
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 2000);
    await expect(s.owner.mutation(api.replayVideos.reviewAndShare, { ...share, reviewedEntireClip: false })).rejects.toThrow("EXPLICIT_REVIEW_REQUIRED");
    await expect(s.owner.mutation(api.replayVideos.reviewAndShare, { ...share, digest: "0".repeat(64) })).rejects.toThrow("VIDEO_CHANGED");
    await s.owner.mutation(api.replayVideos.reviewAndShare, share);
    expect((await s.viewer.mutation(api.replayVideos.open, s.key)).expiresAt).toBe(s.entry.expiresAt);
    const bytes = await s.viewer.mutation(api.replayVideos.readRange, { ...s.key, digest: s.entry.digest, offset: 3, length: 10 });
    expect(bytes).toEqual(s.bytes.slice(3, 13));
  });
  it("rechecks revocation, report/target scope, expiry and deletion for every range and erases all chunks atomically", async () => {
    const s = await ingested();
    const read = { ...s.key, digest: s.entry.digest, offset: 0, length: 8 };
    await s.owner.mutation(api.teams.removeMember, { teamId: s.teamId, subject: "user_videoDeveloper" });
    await expect(s.developer.mutation(api.replayVideos.readRange, read)).rejects.toThrow("FORBIDDEN");
    await s.owner.mutation(api.replayVideos.remove, s.key);
    await expect(s.owner.mutation(api.replayVideos.readRange, read)).rejects.toThrow("VIDEO_UNAVAILABLE");
    expect(await s.t.run(ctx => ctx.db.query("replayVideoChunks").collect())).toEqual([]);
    expect(await s.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
    const record = await s.t.run(ctx => ctx.db.get("replayVideos", s.videoId));
    expect(record).toMatchObject({ state: "deleted", deletionReason: "manual" });
    expect(record?.digest).toBeUndefined();
  });
  it("denies expired bytes before physical cleanup and cleans abandoned or invalid uploads", async () => {
    const s = await ingested();
    vi.useFakeTimers(); vi.setSystemTime(s.entry.expiresAt);
    await expect(s.owner.mutation(api.replayVideos.open, s.key)).rejects.toThrow("VIDEO_EXPIRED");
    await s.t.mutation(internal.replayVideos.expire, { videoId: s.videoId });
    expect(await s.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it.each(["anonymous", "viewer", "outsider", "nonclaimant"])("denies %s upload finalization before reading file data", async who => {
    const s = await ingested();
    const client = who === "anonymous" ? s.t : who === "viewer" ? s.viewer : who === "outsider" ? s.outsider : s.owner;
    await expect(client.action(api.replayVideos.finish, s.key)).rejects.toThrow();
    expect((await s.owner.mutation(api.replayVideos.open, s.key)).digest).toBe(s.entry.digest);
  });
  it("requires an active exact claimant and rejects disabled, expired or unconsented run context", async () => {
    const s = await setup();
    await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, runId: s.runId, recordingSupported: true });
    await expect(s.owner.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId })).rejects.toThrow("INVALID_VIDEO_RUN");
    await s.t.run(ctx => ctx.db.patch("runs", s.runId, { leaseUntil: Date.now() - 1 }));
    await expect(s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId })).rejects.toThrow("INVALID_VIDEO_RUN");
    await s.t.run(async ctx => { await ctx.db.patch("runs", s.runId, { leaseUntil: Date.now() + 60_000 }); await ctx.db.patch("targets", s.targetId, { enabled: false }); });
    await expect(s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId })).rejects.toThrow("INVALID_VIDEO_RUN");
  });
  it("rejects duplicate, skipped, empty, over-limit and short-nonfinal chunks", async () => {
    const s = await setup(); await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, runId: s.runId, recordingSupported: true });
    const videoId = await s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId });
    for (const [index, bytes] of [[1, syntheticWebm()], [0, new ArrayBuffer(0)], [0, new ArrayBuffer(VIDEO_CHUNK_BYTES + 1)], [-1, syntheticWebm()]] as const) await expect(s.developer.mutation(api.replayVideos.append, { teamId: s.teamId, videoId, index, bytes })).rejects.toThrow("INVALID_VIDEO_CHUNK");
    await s.developer.mutation(api.replayVideos.append, { teamId: s.teamId, videoId, index: 0, bytes: syntheticWebm() });
    for (const index of [0, 1]) await expect(s.developer.mutation(api.replayVideos.append, { teamId: s.teamId, videoId, index, bytes: syntheticWebm() })).rejects.toThrow("INVALID_VIDEO_CHUNK");
  });
  it("deletes invalid container parts and never makes them playable", async () => {
    const s = await setup(); await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, runId: s.runId, recordingSupported: true });
    const videoId = await s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId }); const key = { teamId: s.teamId, videoId };
    await s.developer.mutation(api.replayVideos.append, { ...key, index: 0, bytes: syntheticWebm({ audio: true }) });
    await expect(s.developer.action(api.replayVideos.finish, key)).rejects.toThrow("INVALID_REPLAY_VIDEO");
    await expect(s.owner.mutation(api.replayVideos.open, key)).rejects.toThrow("VIDEO_UNAVAILABLE");
    expect(await s.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it("atomically schedules abandonment cleanup and expires all partial storage without upload retry", async () => {
    const s = await setup(); await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, runId: s.runId, recordingSupported: true });
    const videoId = await s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId });
    await s.developer.mutation(api.replayVideos.append, { teamId: s.teamId, videoId, index: 0, bytes: syntheticWebm() });
    const jobs = await s.t.run(ctx => ctx.db.system.query("_scheduled_functions").collect());
    const expiryJobs = jobs.filter(job => job.name === "replayVideos:expire");
    expect(expiryJobs).toHaveLength(2);
    expect(expiryJobs.every(job => JSON.stringify(job.args) === JSON.stringify([{ videoId }]))).toBe(true);
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + VIDEO_INGEST_MS);
    await s.t.mutation(internal.replayVideos.expire, { videoId });
    expect((await s.t.run(ctx => ctx.db.get("replayVideos", videoId)))?.deletionReason).toBe("abandoned");
    expect(await s.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
    await expect(s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId })).rejects.toThrow("VIDEO_ALREADY_EXISTS");
  });
  it("rolls storage deletion, metadata and reviews back together when auditing fails", async () => {
    const s = await ingested(); await s.owner.mutation(api.replayVideos.beginReview, s.key);
    vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("synthetic audit outage"));
    await expect(s.owner.mutation(api.replayVideos.remove, s.key)).rejects.toThrow();
    expect((await s.owner.mutation(api.replayVideos.open, s.key)).state).toBe("quarantined");
    expect(await s.t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(1);
    expect(await s.t.run(ctx => ctx.db.query("replayVideoReviews").collect())).toHaveLength(1);
  });
  it("requires current parent relationships, available storage and bounded range arguments for every delivery", async () => {
    const s = await ingested(); const args = { ...s.key, digest: s.entry.digest, offset: 0, length: 8 };
    for (const patch of [{ offset: -1 }, { offset: 0.5 }, { length: 0 }, { length: VIDEO_CHUNK_BYTES + 1 }, { offset: s.bytes.byteLength }]) await expect(s.owner.mutation(api.replayVideos.readRange, { ...args, ...patch })).rejects.toThrow("INVALID_VIDEO_RANGE");
    const otherTeam = await s.owner.mutation(api.teams.create, { name: "Foreign video context" });
    await s.t.run(ctx => ctx.db.patch("targets", s.targetId, { teamId: otherTeam }));
    await expect(s.owner.mutation(api.replayVideos.readRange, args)).rejects.toThrow("NOT_FOUND");
    await s.owner.mutation(api.replayVideos.remove, s.key);
    expect(await s.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it("ingests, validates, reads and deletes an exact 25 MiB clip without a function argument above one chunk", async () => {
    const s = await setup(); await s.developer.mutation(api.runs.claimNext, { teamId: s.teamId, runId: s.runId, recordingSupported: true });
    const videoId = await s.developer.mutation(api.replayVideos.begin, { teamId: s.teamId, runId: s.runId }); const key = { teamId: s.teamId, videoId };
    const bytes = paddedSyntheticWebm(MAX_VIDEO_BYTES);
    for (let offset = 0; offset < bytes.byteLength; offset += VIDEO_CHUNK_BYTES) await s.developer.mutation(api.replayVideos.append, { ...key, index: offset / VIDEO_CHUNK_BYTES, bytes: bytes.slice(offset, offset + VIDEO_CHUNK_BYTES) });
    await expect(s.developer.mutation(api.replayVideos.append, { ...key, index: 50, bytes: new ArrayBuffer(1) })).rejects.toThrow("INVALID_VIDEO_CHUNK");
    await s.developer.action(api.replayVideos.finish, key);
    const info = await s.owner.mutation(api.replayVideos.open, key); expect(info.byteLength).toBe(MAX_VIDEO_BYTES);
    expect(await s.owner.mutation(api.replayVideos.readRange, { ...key, digest: info.digest, offset: MAX_VIDEO_BYTES - 5, length: 5 })).toEqual(bytes.slice(-5));
    await s.owner.mutation(api.replayVideos.remove, key);
    expect(await s.t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(0);
  }, 30_000);
});
