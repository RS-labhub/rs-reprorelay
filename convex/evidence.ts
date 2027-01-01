import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { can, type Role } from "../src/lib/domain/permissions";
import { buildPlan, validateResult } from "../src/lib/domain/plan";
import { EVIDENCE_PURGE_BATCH, EVIDENCE_RETENTION_MS, MAX_EVIDENCE_BYTES, MAX_EVIDENCE_PER_RUN, prepareEvidencePng, type PreparedEvidencePng } from "../src/lib/domain/evidence";
import { artifactStepSchema } from "../src/lib/domain/worker-artifact";

type EvidenceMetadata = {
  evidenceId: Id<"evidence">; runId: Id<"runs">; state: Doc<"evidence">["state"]; source: "manual";
  uploadedAt: number; expiresAt: number | null; width: number | null; height: number | null; byteLength: number | null;
  reviewedAt: number | null; deletedAt: number | null;
  canRead: boolean; canReview: boolean; canDelete: boolean;
};
type EvidenceList = { teamId: Id<"teams">; runId: Id<"runs">; canUpload: boolean; entries: EvidenceMetadata[]; hasMore: boolean };
type EvidenceBytes = { teamId: Id<"teams">; runId: Id<"runs">; evidenceId: Id<"evidence">; state: "quarantined" | "shared"; source: "manual"; mimeType: "image/png"; png: ArrayBuffer; expiresAt: number };
const nullableNumber = v.union(v.number(), v.null());
const metadataValidator = v.object({
  evidenceId: v.id("evidence"), runId: v.id("runs"), state: v.union(v.literal("quarantined"), v.literal("shared"), v.literal("deleted")), source: v.literal("manual"),
  uploadedAt: v.number(), expiresAt: nullableNumber, width: nullableNumber, height: nullableNumber, byteLength: nullableNumber,
  reviewedAt: nullableNumber, deletedAt: nullableNumber,
  canRead: v.boolean(), canReview: v.boolean(), canDelete: v.boolean(),
});

async function requireRun(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, runId: Id<"runs">): Promise<Doc<"runs">> {
  const run = await ctx.db.get("runs", runId);
  if (!run || run.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  if (run.status !== "completed" && run.status !== "failed") throw new ConvexError("TERMINAL_RUN_REQUIRED");
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  if (report?.teamId !== teamId || target?.teamId !== teamId || report.targetId !== target._id || run.plan.origin !== target.origin) throw new ConvexError("INVALID_RUN_CONTEXT");
  try { buildPlan(run.plan); } catch { throw new ConvexError("INVALID_RUN_CONTEXT"); }
  return run;
}

async function requireEvidence(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, evidenceId: Id<"evidence">): Promise<Doc<"evidence">> {
  const record = await ctx.db.get("evidence", evidenceId);
  if (!record || record.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  return record;
}

function visible(record: Doc<"evidence">, subject: string, role: Role): boolean {
  return record.state === "shared" || can(role, "evidence:review") || (record.uploadedBy === subject && can(role, "evidence:write"));
}

function requireLive(record: Doc<"evidence">): asserts record is Doc<"evidence"> & { storageId: Id<"_storage">; expiresAt: number; state: "quarantined" | "shared" } {
  if (record.state === "deleted" || !record.storageId) throw new ConvexError("NOT_FOUND");
  if (!record.expiresAt || record.expiresAt <= Date.now()) throw new ConvexError("EVIDENCE_EXPIRED");
}

function prepare(input: ArrayBuffer): PreparedEvidencePng {
  try { return prepareEvidencePng(input); } catch { throw new ConvexError("INVALID_EVIDENCE_PNG"); }
}

async function requireStoredFile(ctx: MutationCtx, record: Doc<"evidence"> & { storageId: Id<"_storage"> }): Promise<void> {
  const metadata = await ctx.db.system.get("_storage", record.storageId);
  if (!metadata || metadata.contentType !== "image/png" || metadata.size > MAX_EVIDENCE_BYTES || metadata.size !== record.byteLength) throw new ConvexError("EVIDENCE_UNAVAILABLE");
}

async function storeQuarantine(ctx: MutationCtx, teamId: Id<"teams">, runId: Id<"runs">, subject: string, clean: PreparedEvidencePng, artifact?: { artifactStep: number; artifactDigest: string }): Promise<Id<"evidence">> {
  const existing = await ctx.db.query("evidence").withIndex("by_team_run", (q) => q.eq("teamId", teamId).eq("runId", runId)).take(MAX_EVIDENCE_PER_RUN);
  if (existing.length >= MAX_EVIDENCE_PER_RUN) throw new ConvexError("EVIDENCE_LIMIT");
  const storageId = await ctx.storage.store(new Blob([clean.png], { type: "image/png" }));
  const evidenceId = await ctx.db.insert("evidence", { teamId, runId, uploadedBy: subject, source: "manual", state: "quarantined", storageId, expiresAt: Date.now() + EVIDENCE_RETENTION_MS, width: clean.width, height: clean.height, byteLength: clean.byteLength, ...artifact });
  await audit(ctx, teamId, subject, "evidence.uploaded", evidenceId);
  return evidenceId;
}

export const upload = mutation({
  args: { teamId: v.id("teams"), runId: v.id("runs"), png: v.bytes() },
  returns: v.id("evidence"),
  handler: async (ctx, { teamId, runId, png }): Promise<Id<"evidence">> => {
    const { identity } = await requirePermission(ctx, teamId, "evidence:write");
    await requireRun(ctx, teamId, runId);
    return storeQuarantine(ctx, teamId, runId, identity.subject, prepare(png));
  },
});

type ArtifactStatus = { teamId: Id<"teams">; runId: Id<"runs">; step: number; evidenceId: Id<"evidence">; state: Doc<"evidence">["state"] };
const artifactStatusValidator = v.object({ teamId: v.id("teams"), runId: v.id("runs"), step: v.number(), evidenceId: v.id("evidence"), state: v.union(v.literal("quarantined"), v.literal("shared"), v.literal("deleted")) });
export async function requireArtifactRun(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, runId: Id<"runs">, step: number): Promise<Doc<"runs">> {
  const run = await requireRun(ctx, teamId, runId);
  if (run.status !== "completed") throw new ConvexError("COMPLETED_RUN_REQUIRED");
  try {
    artifactStepSchema.parse(step);
    if (run.plan.actions[step]?.kind !== "assert_text" || !run.result) throw new Error();
    validateResult(run.plan, run.result);
  } catch { throw new ConvexError("INVALID_ARTIFACT_CONTEXT"); }
  return run;
}
async function artifactRecord(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, runId: Id<"runs">, step: number): Promise<Doc<"evidence"> | null> {
  // Reuse the existing bounded lifetime window rather than add another index/table.
  const records = await ctx.db.query("evidence").withIndex("by_team_run", q => q.eq("teamId", teamId).eq("runId", runId)).take(MAX_EVIDENCE_PER_RUN + 1);
  if (records.length > MAX_EVIDENCE_PER_RUN) throw new ConvexError("EVIDENCE_LIMIT");
  const matches = records.filter(record => record.artifactStep === step);
  if (matches.length > 1) throw new ConvexError("INVALID_ARTIFACT_CONTEXT");
  return matches[0] ?? null;
}
function artifactSnapshot(record: Doc<"evidence">): ArtifactStatus {
  if (record.artifactStep === undefined) throw new ConvexError("INVALID_ARTIFACT_CONTEXT");
  return { teamId: record.teamId, runId: record.runId, step: record.artifactStep, evidenceId: record._id, state: record.state };
}

// Shared only after a public identity check or an internal, membership-bound delivery grant check.
export async function quarantineArtifact(ctx: MutationCtx, teamId: Id<"teams">, runId: Id<"runs">, step: number, png: ArrayBuffer, subject: string): Promise<ArtifactStatus> {
  await requireArtifactRun(ctx, teamId, runId, step);
  const previous = await artifactRecord(ctx, teamId, runId, step);
  const clean = prepare(png);
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", clean.png)), byte => byte.toString(16).padStart(2, "0")).join("");
  if (previous) {
    if (previous.uploadedBy !== subject || (previous.state !== "deleted" && previous.artifactDigest !== fingerprint)) throw new ConvexError("ARTIFACT_CONFLICT");
    return artifactSnapshot(previous);
  }
  const evidenceId = await storeQuarantine(ctx, teamId, runId, subject, clean, { artifactStep: step, artifactDigest: fingerprint });
  return { teamId, runId, step, evidenceId, state: "quarantined" };
}

export async function artifactStatusForSubject(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, runId: Id<"runs">, step: number, subject: string, role: Role): Promise<ArtifactStatus | null> {
  await requireArtifactRun(ctx, teamId, runId, step);
  const record = await artifactRecord(ctx, teamId, runId, step);
  return record && visible(record, subject, role) ? artifactSnapshot(record) : null;
}

export const uploadArtifact = mutation({
  args: { teamId: v.id("teams"), runId: v.id("runs"), step: v.number(), png: v.bytes(), authorizeQuarantine: v.boolean(), acknowledgeAdminAccess: v.boolean() },
  returns: artifactStatusValidator,
  handler: async (ctx, { teamId, runId, step, png, authorizeQuarantine, acknowledgeAdminAccess }): Promise<ArtifactStatus> => {
    const { identity } = await requirePermission(ctx, teamId, "evidence:write");
    await requireArtifactRun(ctx, teamId, runId, step);
    if (!authorizeQuarantine || !acknowledgeAdminAccess) throw new ConvexError("EXPLICIT_UPLOAD_REQUIRED");
    return quarantineArtifact(ctx, teamId, runId, step, png, identity.subject);
  },
});

export const artifactStatus = query({
  args: { teamId: v.id("teams"), runId: v.id("runs"), step: v.number() },
  returns: v.union(v.null(), artifactStatusValidator),
  handler: async (ctx, { teamId, runId, step }): Promise<ArtifactStatus | null> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "evidence:write");
    await requireArtifactRun(ctx, teamId, runId, step);
    const record = await artifactRecord(ctx, teamId, runId, step);
    return record && visible(record, identity.subject, membership.role) ? artifactSnapshot(record) : null;
  },
});

export const list = query({
  args: { teamId: v.id("teams"), runId: v.id("runs") },
  returns: v.object({ teamId: v.id("teams"), runId: v.id("runs"), canUpload: v.boolean(), entries: v.array(metadataValidator), hasMore: v.boolean() }),
  handler: async (ctx, { teamId, runId }): Promise<EvidenceList> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    await requireRun(ctx, teamId, runId);
    const records = await ctx.db.query("evidence").withIndex("by_team_run", (q) => q.eq("teamId", teamId).eq("runId", runId)).order("desc").take(MAX_EVIDENCE_PER_RUN + 1);
    // Snapshot hints only: cached subscriptions do not rerun just because time passes.
    // Consumers must also honor expiresAt; read/share mutations recheck the deadline.
    const now = Date.now();
    return {
      teamId, runId, canUpload: can(membership.role, "evidence:write") && records.length < MAX_EVIDENCE_PER_RUN,
      entries: records.slice(0, MAX_EVIDENCE_PER_RUN).filter((record) => visible(record, identity.subject, membership.role)).map((record) => {
        const live = record.state !== "deleted" && !!record.storageId && !!record.expiresAt && record.expiresAt > now;
        return {
          evidenceId: record._id, runId, state: record.state, source: record.source, uploadedAt: record._creationTime,
          expiresAt: record.expiresAt ?? null, width: record.width ?? null, height: record.height ?? null, byteLength: record.byteLength ?? null,
          reviewedAt: record.reviewedAt ?? null, deletedAt: record.deletedAt ?? null,
          canRead: live,
          canReview: live && record.state === "quarantined" && can(membership.role, "evidence:review") && record.uploadedBy !== identity.subject,
          canDelete: record.state !== "deleted" && (can(membership.role, "evidence:review") || (record.uploadedBy === identity.subject && can(membership.role, "evidence:write"))),
        };
      }),
      hasMore: records.length > MAX_EVIDENCE_PER_RUN,
    };
  },
});

// Bytes, not a reusable public storage URL. A mutation makes authorization, expiry and audit atomic.
export const read = mutation({
  args: { teamId: v.id("teams"), evidenceId: v.id("evidence") },
  returns: v.object({ teamId: v.id("teams"), runId: v.id("runs"), evidenceId: v.id("evidence"), state: v.union(v.literal("quarantined"), v.literal("shared")), source: v.literal("manual"), mimeType: v.literal("image/png"), png: v.bytes(), expiresAt: v.number() }),
  handler: async (ctx, { teamId, evidenceId }): Promise<EvidenceBytes> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    const record = await requireEvidence(ctx, teamId, evidenceId);
    if (!visible(record, identity.subject, membership.role)) throw new ConvexError("FORBIDDEN");
    requireLive(record);
    await requireRun(ctx, teamId, record.runId);
    await requireStoredFile(ctx, record);
    const blob = await ctx.storage.get(record.storageId);
    if (!blob || blob.size !== record.byteLength) throw new ConvexError("EVIDENCE_UNAVAILABLE");
    const png = await blob.arrayBuffer();
    await audit(ctx, teamId, identity.subject, "evidence.read", evidenceId);
    return { teamId, runId: record.runId, evidenceId, state: record.state, source: "manual", mimeType: "image/png", png, expiresAt: record.expiresAt };
  },
});

export const reviewAndShare = mutation({
  args: { teamId: v.id("teams"), evidenceId: v.id("evidence"), redactedPng: v.bytes(), reviewedForSensitiveData: v.boolean(), shareWithTeam: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { teamId, evidenceId, redactedPng, reviewedForSensitiveData, shareWithTeam }): Promise<null> => {
    const { identity } = await requirePermission(ctx, teamId, "evidence:review");
    const record = await requireEvidence(ctx, teamId, evidenceId);
    if (record.state !== "quarantined") throw new ConvexError("INVALID_STATE");
    if (record.uploadedBy === identity.subject) throw new ConvexError("INDEPENDENT_REVIEW_REQUIRED");
    if (!reviewedForSensitiveData || !shareWithTeam) throw new ConvexError("EXPLICIT_REVIEW_REQUIRED");
    requireLive(record);
    await requireRun(ctx, teamId, record.runId);
    await requireStoredFile(ctx, record);
    const clean = prepare(redactedPng);
    const storageId = await ctx.storage.store(new Blob([clean.png], { type: "image/png" }));
    await ctx.storage.delete(record.storageId);
    await ctx.db.patch("evidence", evidenceId, { state: "shared", storageId, width: clean.width, height: clean.height, byteLength: clean.byteLength, reviewedBy: identity.subject, reviewedAt: Date.now() });
    await audit(ctx, teamId, identity.subject, "evidence.shared", evidenceId);
    return null;
  },
});

async function erase(ctx: MutationCtx, record: Doc<"evidence">, actor: string, reason: "manual" | "expired"): Promise<void> {
  if (record.storageId && await ctx.db.system.get("_storage", record.storageId)) await ctx.storage.delete(record.storageId);
  await ctx.db.patch("evidence", record._id, { state: "deleted", storageId: undefined, expiresAt: undefined, width: undefined, height: undefined, byteLength: undefined, artifactDigest: undefined, deletedAt: Date.now(), deletionReason: reason });
  await audit(ctx, record.teamId, actor, `evidence.${reason === "expired" ? "expired" : "deleted"}`, record._id);
}

export const remove = mutation({
  args: { teamId: v.id("teams"), evidenceId: v.id("evidence") },
  returns: v.null(),
  handler: async (ctx, { teamId, evidenceId }): Promise<null> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "evidence:write");
    const record = await requireEvidence(ctx, teamId, evidenceId);
    if (!can(membership.role, "evidence:review") && record.uploadedBy !== identity.subject) throw new ConvexError("FORBIDDEN");
    if (record.state === "deleted") throw new ConvexError("INVALID_STATE");
    await erase(ctx, record, identity.subject, "manual");
    return null;
  },
});

// Explicit, team-authorized bounded maintenance only. No cron, scheduler or execution retry.
export const purgeExpired = mutation({
  args: { teamId: v.id("teams") },
  returns: v.object({ deleted: v.number(), hasMore: v.boolean() }),
  handler: async (ctx, { teamId }): Promise<{ deleted: number; hasMore: boolean }> => {
    const { identity } = await requirePermission(ctx, teamId, "evidence:review");
    const expired = await ctx.db.query("evidence").withIndex("by_team_expiry", (q) => q.eq("teamId", teamId).gt("expiresAt", 0).lte("expiresAt", Date.now())).take(EVIDENCE_PURGE_BATCH + 1);
    for (const record of expired.slice(0, EVIDENCE_PURGE_BATCH)) await erase(ctx, record, identity.subject, "expired");
    return { deleted: Math.min(expired.length, EVIDENCE_PURGE_BATCH), hasMore: expired.length > EVIDENCE_PURGE_BATCH };
  },
});
