import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { can } from "../src/lib/domain/permissions";
import { buildPlan } from "../src/lib/domain/plan";
import { MAX_VIDEO_BYTES, MAX_VIDEO_CHUNKS, VIDEO_CHUNK_BYTES, VIDEO_INGEST_MS, VIDEO_RETENTION_MS, validateReplayWebm } from "../src/lib/domain/replay-video";

const scope = { teamId: v.id("teams"), videoId: v.id("replayVideos") };
const maxReviews = 50;
type Ctx = QueryCtx | MutationCtx;
type Video = Doc<"replayVideos">;
type Entry = {
  videoId: Id<"replayVideos">; teamId: Id<"teams">; reportId: Id<"reports">; runId: Id<"runs">;
  state: Video["state"]; createdAt: number; expiresAt: number; sharedAt: number | null;
  width: number | null; height: number | null; durationMs: number | null; byteLength: number;
  digest: string | null; canRead: boolean; canReview: boolean; canDelete: boolean;
};

async function context(ctx: Ctx, teamId: Id<"teams">, runId: Id<"runs">): Promise<Doc<"runs">> {
  const run = await ctx.db.get("runs", runId);
  if (!run || run.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  if (!report || !target || report.teamId !== teamId || target.teamId !== teamId || report.targetId !== target._id || run.plan.origin !== target.origin) throw new ConvexError("NOT_FOUND");
  try { buildPlan(run.plan); } catch { throw new ConvexError("INVALID_VIDEO_RUN"); }
  return run;
}
async function record(ctx: Ctx, teamId: Id<"teams">, videoId: Id<"replayVideos">): Promise<Video> {
  const video = await ctx.db.get("replayVideos", videoId);
  if (!video || video.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  const run = await context(ctx, teamId, video.runId);
  if (run.reportId !== video.reportId || run.targetId !== video.targetId || !run.recordVideo || !run.videoApproved) throw new ConvexError("INVALID_VIDEO_RUN");
  return video;
}
function visible(video: Video, membership: Doc<"memberships">): boolean {
  return video.state === "shared" || video.state === "deleted" && video.sharedAt !== undefined || can(membership.role, "evidence:review") || membership._id === video.uploaderMembershipId && can(membership.role, "evidence:write");
}
function live(video: Video): asserts video is Video & { digest: string; width: number; height: number; durationMs: number; state: "quarantined" | "shared" } {
  if (video.state !== "quarantined" && video.state !== "shared" || !video.digest || !video.width || !video.height || !video.durationMs) throw new ConvexError("VIDEO_UNAVAILABLE");
  if (video.expiresAt <= Date.now()) throw new ConvexError("VIDEO_EXPIRED");
}
async function ingestRun(ctx: Ctx, teamId: Id<"teams">, runId: Id<"runs">): Promise<ReturnType<typeof requirePermission> extends Promise<infer T> ? T : never> {
  const access = await requirePermission(ctx, teamId, "run:execute");
  const run = await context(ctx, teamId, runId);
  const target = await ctx.db.get("targets", run.targetId);
  if (run.status !== "running" || run.claimedBy !== access.identity.subject || !run.leaseUntil || run.leaseUntil <= Date.now() || !run.recordVideo || !run.videoApproved || !target?.enabled) throw new ConvexError("INVALID_VIDEO_RUN");
  if (run.browserSession && run.browserSession.state !== "closed") throw new ConvexError("INVALID_VIDEO_RUN");
  return access;
}
async function ingest(ctx: Ctx, teamId: Id<"teams">, videoId: Id<"replayVideos">): Promise<Video> {
  const access = await requirePermission(ctx, teamId, "run:execute");
  const video = await record(ctx, teamId, videoId);
  await ingestRun(ctx, teamId, video.runId);
  if (video.uploadedBy !== access.identity.subject || video.uploaderMembershipId !== access.membership._id || video.state !== "ingesting" || video.ingestUntil <= Date.now()) throw new ConvexError("INVALID_VIDEO_INGEST");
  return video;
}
function entry(video: Video, membership: Doc<"memberships">, now: number): Entry {
  const available = (video.state === "quarantined" || video.state === "shared") && !!video.digest && video.expiresAt > now;
  return {
    videoId: video._id, teamId: video.teamId, reportId: video.reportId, runId: video.runId, state: video.state, createdAt: video.createdAt, expiresAt: video.expiresAt, sharedAt: video.sharedAt ?? null,
    width: video.width ?? null, height: video.height ?? null, durationMs: video.durationMs ?? null, byteLength: video.byteLength, digest: video.digest ?? null,
    canRead: available, canReview: available && video.state === "quarantined" && can(membership.role, "evidence:review") && membership.subject !== video.uploadedBy,
    canDelete: video.state !== "deleted" && (can(membership.role, "evidence:review") || membership._id === video.uploaderMembershipId && can(membership.role, "evidence:write")),
  };
}

// Each part is stored and registered in one transaction, so interrupted uploads cannot orphan a blob.
export const begin = mutation({
  args: { teamId: v.id("teams"), runId: v.id("runs") }, returns: v.id("replayVideos"),
  handler: async (ctx, { teamId, runId }): Promise<Id<"replayVideos">> => {
    const { identity, membership } = await ingestRun(ctx, teamId, runId);
    const run = await context(ctx, teamId, runId);
    const existing = await ctx.db.query("replayVideos").withIndex("by_team_run", q => q.eq("teamId", teamId).eq("runId", runId)).first();
    if (existing) throw new ConvexError("VIDEO_ALREADY_EXISTS");
    const now = Date.now();
    const videoId = await ctx.db.insert("replayVideos", { teamId, reportId: run.reportId, targetId: run.targetId, runId, uploadedBy: identity.subject, uploaderMembershipId: membership._id, createdAt: now, expiresAt: now + VIDEO_RETENTION_MS, ingestUntil: now + VIDEO_INGEST_MS, state: "ingesting", chunkCount: 0, byteLength: 0 });
    await ctx.scheduler.runAt(now + VIDEO_INGEST_MS, internal.replayVideos.expire, { videoId });
    await ctx.scheduler.runAt(now + VIDEO_RETENTION_MS, internal.replayVideos.expire, { videoId });
    await audit(ctx, teamId, identity.subject, "video.ingest_started", videoId);
    return videoId;
  },
});
export const append = mutation({
  args: { ...scope, index: v.number(), bytes: v.bytes() }, returns: v.null(),
  handler: async (ctx, { teamId, videoId, index, bytes }): Promise<null> => {
    const video = await ingest(ctx, teamId, videoId);
    if (!Number.isSafeInteger(index) || index !== video.chunkCount || index >= MAX_VIDEO_CHUNKS || !bytes.byteLength || bytes.byteLength > VIDEO_CHUNK_BYTES || video.byteLength !== index * VIDEO_CHUNK_BYTES || video.byteLength + bytes.byteLength > MAX_VIDEO_BYTES) throw new ConvexError("INVALID_VIDEO_CHUNK");
    const storageId = await ctx.storage.store(new Blob([bytes], { type: "application/octet-stream" }));
    await ctx.db.insert("replayVideoChunks", { videoId, index, storageId, byteLength: bytes.byteLength });
    await ctx.db.patch("replayVideos", videoId, { chunkCount: index + 1, byteLength: video.byteLength + bytes.byteLength });
    return null;
  },
});
export const ingestManifest = internalQuery({
  args: scope,
  handler: async (ctx, { teamId, videoId }): Promise<{ video: Video; chunks: Doc<"replayVideoChunks">[] }> => {
    const video = await ingest(ctx, teamId, videoId);
    const chunks = await ctx.db.query("replayVideoChunks").withIndex("by_video_index", q => q.eq("videoId", videoId)).take(MAX_VIDEO_CHUNKS + 1);
    if (!chunks.length || chunks.length !== video.chunkCount || chunks.length > MAX_VIDEO_CHUNKS || chunks.some((c, i) => c.index !== i || c.byteLength <= 0 || c.byteLength > VIDEO_CHUNK_BYTES || i < chunks.length - 1 && c.byteLength !== VIDEO_CHUNK_BYTES) || chunks.reduce((n, c) => n + c.byteLength, 0) !== video.byteLength) throw new ConvexError("INVALID_VIDEO_CHUNK");
    return { video, chunks };
  },
});
export const validateCommit = internalMutation({
  args: { ...scope, digest: v.string(), width: v.number(), height: v.number(), durationMs: v.number(), byteLength: v.number(), chunkCount: v.number() }, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const video = await ingest(ctx, args.teamId, args.videoId);
    if (video.byteLength !== args.byteLength || video.chunkCount !== args.chunkCount || !/^[a-f0-9]{64}$/.test(args.digest)) throw new ConvexError("VIDEO_CHANGED");
    await ctx.db.patch("replayVideos", video._id, { state: "quarantined", digest: args.digest, width: args.width, height: args.height, durationMs: args.durationMs });
    await audit(ctx, video.teamId, video.uploadedBy, "video.quarantined", video._id);
    return null;
  },
});
export const finish = action({
  args: scope, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    if (!await ctx.auth.getUserIdentity()) throw new ConvexError("UNAUTHENTICATED");
    // Authorization precedes file reads. This manifest is internal and never returns to the caller.
    const { video, chunks } = await ctx.runQuery(internal.replayVideos.ingestManifest, args);
    try {
      const bytes = new Uint8Array(video.byteLength); let offset = 0;
      for (const chunk of chunks) {
        const blob = await ctx.storage.get(chunk.storageId);
        if (!blob || blob.size !== chunk.byteLength) throw new Error();
        bytes.set(new Uint8Array(await blob.arrayBuffer()), offset); offset += blob.size;
      }
      const info = validateReplayWebm(bytes.buffer);
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
      await ctx.runMutation(internal.replayVideos.validateCommit, { ...args, ...info, digest, chunkCount: chunks.length });
      return null;
    } catch {
      await ctx.runMutation(internal.replayVideos.reject, { videoId: video._id });
      throw new ConvexError("INVALID_REPLAY_VIDEO");
    }
  },
});

export const forRun = query({
  args: { teamId: v.id("teams"), runId: v.id("runs"), checkedAt: v.optional(v.number()) },
  handler: async (ctx, { teamId, runId, checkedAt = 0 }): Promise<{ teamId: Id<"teams">; runId: Id<"runs">; recordingRequested: boolean; entry: Entry | null }> => {
    const { membership } = await requirePermission(ctx, teamId, "read");
    if (!Number.isSafeInteger(checkedAt) || checkedAt < 0 || checkedAt > 8_640_000_000_000_000) throw new ConvexError("INVALID_VIDEO_RANGE");
    const run = await context(ctx, teamId, runId);
    const video = await ctx.db.query("replayVideos").withIndex("by_team_run", q => q.eq("teamId", teamId).eq("runId", runId)).unique();
    if (video && (video.reportId !== run.reportId || video.targetId !== run.targetId)) throw new ConvexError("NOT_FOUND");
    return { teamId, runId, recordingRequested: !!run.recordVideo, entry: video && visible(video, membership) ? entry(video, membership, checkedAt) : null };
  },
});
export const open = mutation({
  args: scope,
  handler: async (ctx, { teamId, videoId }): Promise<Entry & { digest: string }> => {
    const { membership, identity } = await requirePermission(ctx, teamId, "read");
    const video = await record(ctx, teamId, videoId);
    if (!visible(video, membership)) throw new ConvexError("FORBIDDEN");
    live(video);
    await audit(ctx, teamId, identity.subject, "video.opened", videoId);
    return { ...entry(video, membership, Date.now()), digest: video.digest };
  },
});
export const readRange = mutation({
  args: { ...scope, digest: v.string(), offset: v.number(), length: v.number() }, returns: v.bytes(),
  handler: async (ctx, { teamId, videoId, digest, offset, length }): Promise<ArrayBuffer> => {
    const { membership, identity } = await requirePermission(ctx, teamId, "read");
    const video = await record(ctx, teamId, videoId);
    if (!visible(video, membership)) throw new ConvexError("FORBIDDEN");
    live(video);
    if (video.digest !== digest) throw new ConvexError("VIDEO_CHANGED");
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 1 || length > VIDEO_CHUNK_BYTES || offset + length > video.byteLength || Math.floor(offset / VIDEO_CHUNK_BYTES) !== Math.floor((offset + length - 1) / VIDEO_CHUNK_BYTES)) throw new ConvexError("INVALID_VIDEO_RANGE");
    const chunk = await ctx.db.query("replayVideoChunks").withIndex("by_video_index", q => q.eq("videoId", videoId).eq("index", Math.floor(offset / VIDEO_CHUNK_BYTES))).unique();
    if (!chunk) throw new ConvexError("VIDEO_UNAVAILABLE");
    const blob = await ctx.storage.get(chunk.storageId);
    if (!blob || blob.size !== chunk.byteLength) throw new ConvexError("VIDEO_UNAVAILABLE");
    const review = await ctx.db.query("replayVideoReviews").withIndex("by_video_member", q => q.eq("videoId", videoId).eq("membershipId", membership._id)).unique();
    if (review && review.digest === digest && offset <= review.deliveredThrough) await ctx.db.patch("replayVideoReviews", review._id, { deliveredThrough: Math.max(review.deliveredThrough, offset + length) });
    await audit(ctx, teamId, identity.subject, "video.bytes_read", videoId);
    return blob.slice(offset % VIDEO_CHUNK_BYTES, offset % VIDEO_CHUNK_BYTES + length).arrayBuffer();
  },
});

async function independent(ctx: Ctx, teamId: Id<"teams">, videoId: Id<"replayVideos">) {
  const access = await requirePermission(ctx, teamId, "evidence:review");
  const video = await record(ctx, teamId, videoId); live(video);
  if (video.state !== "quarantined") throw new ConvexError("VIDEO_CHANGED");
  if (video.uploadedBy === access.identity.subject) throw new ConvexError("INDEPENDENT_REVIEW_REQUIRED");
  return { ...access, video };
}
export const beginReview = mutation({
  args: scope, returns: v.null(),
  handler: async (ctx, { teamId, videoId }): Promise<null> => {
    const { video, membership, identity } = await independent(ctx, teamId, videoId);
    const review = await ctx.db.query("replayVideoReviews").withIndex("by_video_member", q => q.eq("videoId", videoId).eq("membershipId", membership._id)).unique();
    const fields = { videoId, membershipId: membership._id, digest: video.digest, startedAt: Date.now(), deliveredThrough: 0 };
    if (review) await ctx.db.patch("replayVideoReviews", review._id, fields);
    else {
      const reviews = await ctx.db.query("replayVideoReviews").withIndex("by_video_member", q => q.eq("videoId", videoId)).take(maxReviews);
      if (reviews.length >= maxReviews) throw new ConvexError("VIDEO_REVIEW_LIMIT");
      await ctx.db.insert("replayVideoReviews", fields);
    }
    await audit(ctx, teamId, identity.subject, "video.review_started", videoId);
    return null;
  },
});
export const reviewAndShare = mutation({
  args: { ...scope, digest: v.string(), reviewedEntireClip: v.boolean(), reviewedForSensitiveData: v.boolean(), shareWithTeam: v.boolean() }, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const { video, membership, identity } = await independent(ctx, args.teamId, args.videoId);
    if (!args.reviewedEntireClip || !args.reviewedForSensitiveData || !args.shareWithTeam) throw new ConvexError("EXPLICIT_REVIEW_REQUIRED");
    if (args.digest !== video.digest) throw new ConvexError("VIDEO_CHANGED");
    const review = await ctx.db.query("replayVideoReviews").withIndex("by_video_member", q => q.eq("videoId", video._id).eq("membershipId", membership._id)).unique();
    if (!review || review.digest !== video.digest || review.deliveredThrough !== video.byteLength || Date.now() - review.startedAt < video.durationMs) throw new ConvexError("WHOLE_CLIP_REVIEW_REQUIRED");
    const chunks = await ctx.db.query("replayVideoChunks").withIndex("by_video_index", q => q.eq("videoId", video._id)).take(MAX_VIDEO_CHUNKS + 1);
    if (chunks.length !== video.chunkCount || chunks.length > MAX_VIDEO_CHUNKS) throw new ConvexError("VIDEO_UNAVAILABLE");
    for (const [index, chunk] of chunks.entries()) {
      const file = await ctx.db.system.get("_storage", chunk.storageId);
      if (chunk.index !== index || !file || file.contentType !== "application/octet-stream" || file.size !== chunk.byteLength) throw new ConvexError("VIDEO_UNAVAILABLE");
    }
    await ctx.db.patch("replayVideos", video._id, { state: "shared", reviewedBy: identity.subject, sharedAt: Date.now() });
    await audit(ctx, video.teamId, identity.subject, "video.shared", video._id);
    return null;
  },
});

async function erase(ctx: MutationCtx, video: Video, reason: NonNullable<Video["deletionReason"]>, actor: string): Promise<void> {
  const chunks = await ctx.db.query("replayVideoChunks").withIndex("by_video_index", q => q.eq("videoId", video._id)).take(MAX_VIDEO_CHUNKS + 1);
  const reviews = await ctx.db.query("replayVideoReviews").withIndex("by_video_member", q => q.eq("videoId", video._id)).take(maxReviews + 1);
  if (chunks.length > MAX_VIDEO_CHUNKS || reviews.length > maxReviews) throw new ConvexError("INVALID_VIDEO_INGEST");
  for (const chunk of chunks) { if (await ctx.db.system.get("_storage", chunk.storageId)) await ctx.storage.delete(chunk.storageId); await ctx.db.delete("replayVideoChunks", chunk._id); }
  for (const review of reviews) await ctx.db.delete("replayVideoReviews", review._id);
  await ctx.db.patch("replayVideos", video._id, { state: "deleted", chunkCount: 0, byteLength: 0, digest: undefined, width: undefined, height: undefined, durationMs: undefined, deletedAt: Date.now(), deletionReason: reason });
  await audit(ctx, video.teamId, actor, `video.${reason}`, video._id);
}
export const remove = mutation({
  args: scope, returns: v.null(),
  handler: async (ctx, { teamId, videoId }): Promise<null> => {
    const { membership, identity } = await requirePermission(ctx, teamId, "evidence:write");
    // Deletion can reconcile broken parent context without allowing arbitrary file selection.
    const video = await ctx.db.get("replayVideos", videoId);
    if (!video || video.teamId !== teamId) throw new ConvexError("NOT_FOUND");
    if (!can(membership.role, "evidence:review") && video.uploaderMembershipId !== membership._id) throw new ConvexError("FORBIDDEN");
    if (video.state === "deleted") throw new ConvexError("VIDEO_UNAVAILABLE");
    await erase(ctx, video, "manual", identity.subject); return null;
  },
});
export const expire = internalMutation({
  args: { videoId: v.id("replayVideos") }, returns: v.null(),
  handler: async (ctx, { videoId }): Promise<null> => {
    const video = await ctx.db.get("replayVideos", videoId);
    if (video && video.state !== "deleted" && (video.expiresAt <= Date.now() || video.state === "ingesting" && video.ingestUntil <= Date.now())) await erase(ctx, video, video.state === "ingesting" ? "abandoned" : "expired", "retention");
    return null;
  },
});
export const reject = internalMutation({
  args: { videoId: v.id("replayVideos") }, returns: v.null(),
  handler: async (ctx, { videoId }): Promise<null> => {
    const video = await ctx.db.get("replayVideos", videoId);
    if (video?.state === "ingesting") await erase(ctx, video, "invalid", "validation");
    return null;
  },
});
