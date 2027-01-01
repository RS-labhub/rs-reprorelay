import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { buildPlan } from "../../src/lib/domain/plan";
import { inspectObservation, needsAttention } from "../../src/lib/domain/run-inspection";

/** Revalidate related records so no copied private context outlives its authority. */
export async function issueContext(ctx: QueryCtx | MutationCtx, run: Doc<"runs">) {
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  if (!report || !target || report.teamId !== run.teamId || target.teamId !== run.teamId || report.targetId !== target._id || run.plan.origin !== target.origin) return null;
  try {
    const plan = buildPlan(run.plan);
    const observation = inspectObservation({ status: run.status, plan, result: run.result, failureCode: run.failureCode });
    if (!needsAttention(run.status, observation.kind)) return null;
    const kind = observation.kind;
    if (kind !== "assertion_mismatch" && kind !== "execution_failed" && kind !== "cleanup_failed" && kind !== "lease_expired") return null;
    return { report, target, kind };
  } catch { return null; }
}

/** Called only within authorized terminal run mutations, never from a client endpoint. */
export async function notifyRunIssue(ctx: MutationCtx, run: Doc<"runs">): Promise<void> {
  const context = await issueContext(ctx, run);
  if (!context) return;
  const recipients = new Set([context.report.createdBy, run.requestedBy, run.approvedBy].filter((subject): subject is string => Boolean(subject)));
  for (const subject of recipients) {
    const member = await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", run.teamId).eq("subject", subject)).unique();
    if (!member || member.retainedForDeletion) continue;
    const existing = await ctx.db.query("notifications").withIndex("by_recipient_run", q => q.eq("recipientMembershipId", member._id).eq("runId", run._id)).unique();
    if (!existing) await ctx.db.insert("notifications", { teamId: run.teamId, recipientMembershipId: member._id, runId: run._id, kind: context.kind, recordedAt: run.completedAt ?? Date.now() });
  }
}
