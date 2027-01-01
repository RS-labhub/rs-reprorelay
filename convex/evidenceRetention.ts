import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { audit } from "./lib/auth";
import {
  eraseEvidence,
  ownsEvidenceFile,
  RETENTION_ACTOR,
} from "./lib/evidence-storage";
import { EVIDENCE_PURGE_BATCH } from "../src/lib/domain/evidence";

type CleanupResult = {
  expired: number;
  orphaned: number;
  blocked: number;
  hasMore: boolean;
};

type ScanKind = Doc<"evidenceRetentionCursors">["kind"];

async function scanProgress(ctx: MutationCtx, kind: ScanKind, now: number) {
  const state = await ctx.db
    .query("evidenceRetentionCursors")
    .withIndex("by_kind", (q) => q.eq("kind", kind))
    .unique();
  const continuing =
    state !== null && state.cursor !== null && state.cutoff <= now;
  return {
    state,
    cutoff: continuing ? state.cutoff : now,
    cursor: continuing ? state.cursor : null,
  };
}

async function advanceScan(
  ctx: MutationCtx,
  kind: ScanKind,
  state: Doc<"evidenceRetentionCursors"> | null,
  cutoff: number,
  page: { isDone: boolean; continueCursor: string },
): Promise<void> {
  const next = {
    kind,
    cutoff,
    cursor: page.isDone ? null : page.continueCursor,
  };
  if (state) await ctx.db.patch("evidenceRetentionCursors", state._id, next);
  else await ctx.db.insert("evidenceRetentionCursors", next);
}

export async function purgeScreenshots(
  ctx: MutationCtx,
): Promise<CleanupResult> {
  const now = Date.now();
  const { state, cutoff, cursor } = await scanProgress(ctx, "evidence", now);
  let expired = 0,
    orphaned = 0,
    blocked = 0;
  const due = await ctx.db
    .query("evidence")
    .withIndex("by_expiry", (q) =>
      q.gt("expiresAt", 0).lte("expiresAt", cutoff),
    )
    .paginate({
      numItems: EVIDENCE_PURGE_BATCH,
      maximumRowsRead: EVIDENCE_PURGE_BATCH,
      cursor,
    });
  for (const record of due.page) {
    if (!(await ownsEvidenceFile(ctx, record))) {
      blocked++;
      continue;
    }
    await eraseEvidence(ctx, record, RETENTION_ACTOR, "expired");
    if (record.state === "deleted") orphaned++;
    else expired++;
  }
  await advanceScan(ctx, "evidence", state, cutoff, due);
  const remaining = await ctx.db
    .query("evidence")
    .withIndex("by_expiry", (q) => q.gt("expiresAt", 0).lte("expiresAt", now))
    .first();
  return { expired, orphaned, blocked, hasMore: remaining !== null };
}

export async function purgeOwnedEvidenceFiles(
  ctx: MutationCtx,
): Promise<CleanupResult> {
  const now = Date.now();
  const { state, cutoff, cursor } = await scanProgress(ctx, "files", now);
  let expired = 0,
    orphaned = 0,
    blocked = 0;

  // Only proven evidence-owned files are eligible, including abandoned originals.
  // Unidentified _storage objects are never inferred to be screenshots.
  const files = await ctx.db
    .query("evidenceFiles")
    .withIndex("by_expiry", (q) => q.lte("expiresAt", cutoff))
    .paginate({
      numItems: EVIDENCE_PURGE_BATCH,
      maximumRowsRead: EVIDENCE_PURGE_BATCH,
      cursor,
    });
  for (const file of files.page) {
    const owners = await ctx.db
      .query("evidenceFiles")
      .withIndex("by_storage", (q) => q.eq("storageId", file.storageId))
      .take(2);
    if (owners.length !== 1 || owners[0]._id !== file._id) {
      blocked++;
      continue;
    }
    const references = await ctx.db
      .query("evidence")
      .withIndex("by_storage", (q) => q.eq("storageId", file.storageId))
      .take(2);
    if (references.length) {
      const record = references[0];
      if (
        references.length !== 1 ||
        record._id !== file.evidenceId ||
        record.teamId !== file.teamId
      ) {
        blocked++;
        continue;
      }
      // The original tracked deadline survives missing or incorrectly extended metadata.
      await eraseEvidence(ctx, record, RETENTION_ACTOR, "expired");
      if (record.state === "deleted") orphaned++;
      else expired++;
    } else {
      if (await ctx.db.system.get("_storage", file.storageId))
        await ctx.storage.delete(file.storageId);
      await ctx.db.delete("evidenceFiles", file._id);
      await audit(
        ctx,
        file.teamId,
        RETENTION_ACTOR,
        "evidence.orphan_deleted",
        file.evidenceId,
      );
      orphaned++;
    }
  }
  await advanceScan(ctx, "files", state, cutoff, files);
  const remaining = await ctx.db
    .query("evidenceFiles")
    .withIndex("by_expiry", (q) => q.lte("expiresAt", now))
    .first();
  return { expired, orphaned, blocked, hasMore: remaining !== null };
}

const cleanupResult = v.object({
  expired: v.number(),
  orphaned: v.number(),
  blocked: v.number(),
  hasMore: v.boolean(),
});

export const purge = internalMutation({
  args: {},
  returns: cleanupResult,
  handler: purgeScreenshots,
});

export const purgeFiles = internalMutation({
  args: {},
  returns: cleanupResult,
  handler: purgeOwnedEvidenceFiles,
});
