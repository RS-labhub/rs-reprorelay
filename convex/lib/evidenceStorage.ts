import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { audit } from "./auth";

export const RETENTION_ACTOR = "system:evidence-retention";

export async function trackEvidenceFile(ctx: MutationCtx, file: Omit<Doc<"evidenceFiles">, "_id" | "_creationTime">): Promise<void> {
  await ctx.db.insert("evidenceFiles", file);
}

export async function ownsEvidenceFile(ctx: MutationCtx, record: Doc<"evidence">): Promise<boolean> {
  const storageId = record.storageId;
  if (!storageId) return true;
  const files = await ctx.db.query("evidenceFiles").withIndex("by_storage", q => q.eq("storageId", storageId)).take(2);
  if (files.length > 1 || files.some(file => file.teamId !== record.teamId || file.evidenceId !== record._id)) return false;
  const references = await ctx.db.query("evidence").withIndex("by_storage", q => q.eq("storageId", storageId)).take(2);
  return references.length === 1 && references[0]._id === record._id;
}

export async function deleteEvidenceFile(ctx: MutationCtx, record: Doc<"evidence">): Promise<void> {
  const storageId = record.storageId;
  if (!storageId) return;
  if (!await ownsEvidenceFile(ctx, record)) throw new ConvexError("EVIDENCE_STORAGE_CONFLICT");
  if (await ctx.db.system.get("_storage", storageId)) await ctx.storage.delete(storageId);
  const file = await ctx.db.query("evidenceFiles").withIndex("by_storage", q => q.eq("storageId", storageId)).unique();
  if (file) await ctx.db.delete("evidenceFiles", file._id);
}

export async function eraseEvidence(ctx: MutationCtx, record: Doc<"evidence">, actor: string, reason: "manual" | "expired"): Promise<void> {
  await deleteEvidenceFile(ctx, record);
  await ctx.db.patch("evidence", record._id, {
    state: "deleted", storageId: undefined, expiresAt: undefined, width: undefined, height: undefined, byteLength: undefined, artifactDigest: undefined,
    deletedAt: record.state === "deleted" ? record.deletedAt ?? Date.now() : Date.now(),
    deletionReason: record.state === "deleted" ? record.deletionReason ?? reason : reason,
  });
  await audit(ctx, record.teamId, actor, record.state === "deleted" ? "evidence.orphan_deleted" : `evidence.${reason === "expired" ? "expired" : "deleted"}`, record._id);
}
