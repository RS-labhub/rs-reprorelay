import { ConvexError, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { verificationSource } from "../validators";
import { buildPlan, validateResult } from "../../src/lib/domain/plan";
import { verificationSourceKey } from "../../src/lib/domain/verification";

export type Source = Infer<typeof verificationSource>;
const text = (value: string, limit: number): boolean => Boolean(value.trim()) && value.length <= limit;
export function independentCompletion(run: Doc<"runs">): boolean {
  return run.status === "completed" && !run.failureCode && Boolean(run.requestedBy.trim()) && Boolean(run.approvedBy?.trim()) && run.requestedBy !== run.approvedBy && Boolean(run.claimedBy?.trim()) && [run.approvedAt, run.completedAt, run.leaseUntil].every((time) => typeof time === "number" && Number.isFinite(time) && time >= 0) && run.approvedAt! <= run.completedAt! && run.completedAt! < run.leaseUntil!;
}

export async function readVerificationSource(ctx: QueryCtx | MutationCtx, run: Doc<"runs">): Promise<Source> {
  if (run.verification || !independentCompletion(run) || !run.result) throw new ConvexError("INVALID_VERIFICATION_CONTEXT");
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  if (!report || !target || report.teamId !== run.teamId || target.teamId !== run.teamId || report.targetId !== target._id || run.plan.origin !== target.origin || !text(report.title, 160) || !text(report.description, 4000) || !text(target.name, 80)) throw new ConvexError("INVALID_VERIFICATION_CONTEXT");
  try {
    const plan = buildPlan(run.plan), result = validateResult(plan, run.result);
    return { reportId: report._id, targetId: target._id, reportTitle: report.title, reportDescription: report.description, targetName: target.name, targetOrigin: target.origin, targetEnabled: target.enabled, requestedBy: run.requestedBy, approvedBy: run.approvedBy!, approvedAt: run.approvedAt!, claimedBy: run.claimedBy!, leaseUntil: run.leaseUntil!, completedAt: run.completedAt!, plan, result };
  } catch { throw new ConvexError("INVALID_VERIFICATION_CONTEXT"); }
}

/** Existing lifecycle mutations call this without granting new worker operations. */
export async function validateVerification(ctx: QueryCtx | MutationCtx, run: Doc<"runs">): Promise<void> {
  if (!run.verification) return;
  try {
    const original = await ctx.db.get("runs", run.verification.sourceRunId);
    if (!original || original.teamId !== run.teamId) throw new ConvexError("INVALID_VERIFICATION_CONTEXT");
    const source = await readVerificationSource(ctx, original);
    if (verificationSourceKey(source) !== verificationSourceKey(run.verification.source)) throw new ConvexError("VERIFICATION_CHANGED");
    const plan = buildPlan(run.plan);
    if (source.result.assertions.every((item) => item.passed) || run.reportId !== original.reportId || run.targetId !== original.targetId || plan.origin !== source.plan.origin || JSON.stringify(plan.actions) !== JSON.stringify(source.plan.actions) || (["queued", "running", "completed"].includes(run.status) && (!run.approvedBy?.trim() || run.approvedBy === run.requestedBy || !Number.isFinite(run.approvedAt)))) throw new ConvexError("INVALID_VERIFICATION_CONTEXT");
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    throw new ConvexError("INVALID_VERIFICATION_CONTEXT");
  }
}
