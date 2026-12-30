import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { independentCompletion, readVerificationSource, validateVerification, type Source } from "./lib/verification";
import { verificationSource } from "./validators";
import { buildPlan } from "../src/lib/domain/plan";
import { can } from "../src/lib/domain/permissions";
import { compareVerification, verificationSourceKey, type VerificationKind, type VerificationRow } from "../src/lib/domain/verification";
import type { RunState } from "../src/lib/domain/run-inspection";

type Comparison = { runId: Id<"runs">; sourceRunId: Id<"runs">; status: RunState; path: string | null; requestedBy: string; approvedBy: string | null; completedAt: number | null; kind: VerificationKind; rows: VerificationRow[] };
type Data = { teamId: Id<"teams">; runId: Id<"runs">; sourceRunId: Id<"runs">; source: Source | null; canRequest: boolean; requestBlock: "role" | "source_passed" | "target_disabled" | "invalid_source" | "child" | null; entries: { runId: Id<"runs">; status: RunState; requestedAt: number; path: string | null }[]; hasMore: boolean; comparison: Comparison | null };

export const request = mutation({
  args: { teamId: v.id("teams"), sourceRunId: v.id("runs"), fixedPath: v.string(), reviewedAsNewRun: v.boolean(), expectedSource: verificationSource },
  returns: v.id("runs"),
  handler: async (ctx, args): Promise<Id<"runs">> => {
    const { identity } = await requirePermission(ctx, args.teamId, "report:write");
    const original = await ctx.db.get("runs", args.sourceRunId);
    if (!original || original.teamId !== args.teamId) throw new ConvexError("NOT_FOUND");
    const source = await readVerificationSource(ctx, original);
    if (!source.targetEnabled) throw new ConvexError("TARGET_DISABLED");
    if (source.result.assertions.every((item) => item.passed)) throw new ConvexError("INVALID_VERIFICATION_CONTEXT");
    if (!args.reviewedAsNewRun) throw new ConvexError("EXPLICIT_VERIFICATION_REVIEW_REQUIRED");
    try { if (verificationSourceKey(source) !== verificationSourceKey(args.expectedSource)) throw new Error(); }
    catch { throw new ConvexError("VERIFICATION_CHANGED"); }
    const plan = buildPlan({ ...source.plan, path: args.fixedPath });
    const id = await ctx.db.insert("runs", { teamId: args.teamId, reportId: source.reportId, targetId: source.targetId, plan, status: "awaiting_approval", requestedBy: identity.subject, verification: { sourceRunId: original._id, source } });
    await audit(ctx, args.teamId, identity.subject, "run.requested", id);
    await audit(ctx, args.teamId, identity.subject, "verification.requested", id);
    return id;
  },
});

export const context = query({
  args: { teamId: v.id("teams"), runId: v.id("runs"), verificationId: v.optional(v.id("runs")) },
  handler: async (ctx, { teamId, runId, verificationId }): Promise<Data> => {
    const { membership } = await requirePermission(ctx, teamId, "read");
    const viewed = await ctx.db.get("runs", runId);
    if (!viewed || viewed.teamId !== teamId) throw new ConvexError("NOT_FOUND");
    const sourceRunId = viewed.verification?.sourceRunId ?? runId;
    const original = sourceRunId === runId ? viewed : await ctx.db.get("runs", sourceRunId);
    if (!original || original.teamId !== teamId) throw new ConvexError("NOT_FOUND");
    let source: Source | null = null;
    try { source = await readVerificationSource(ctx, original); } catch { /* Invalid source data never becomes a usable comparison. */ }
    const candidates = await ctx.db.query("runs").withIndex("by_team_source", (q) => q.eq("teamId", teamId).eq("verification.sourceRunId", sourceRunId)).order("desc").take(21);
    const selectedId = verificationId ?? (viewed.verification ? runId : undefined);
    let comparison: Comparison | null = null;
    if (selectedId) {
      const selected = await ctx.db.get("runs", selectedId);
      if (!selected || selected.teamId !== teamId || selected.verification?.sourceRunId !== sourceRunId) throw new ConvexError("NOT_FOUND");
      comparison = { runId: selectedId, sourceRunId, status: selected.status, path: null, requestedBy: selected.requestedBy, approvedBy: null, completedAt: selected.completedAt ?? null, kind: "unavailable", rows: [] };
      try {
        await validateVerification(ctx, selected);
        if (!source) throw new Error();
        comparison = { ...comparison, path: selected.plan.path, approvedBy: selected.approvedBy ?? null, ...compareVerification({ sourcePlan: source.plan, sourceResult: source.result, plan: selected.plan, status: selected.status, result: selected.result, failureCode: selected.failureCode, independentCompletion: independentCompletion(selected) }) };
      } catch { /* Do not reconstruct invalid snapshots, joins, approvals or result sets. */ }
    }
    const requestBlock: Data["requestBlock"] = !source ? "invalid_source" : viewed.verification ? "child" : !can(membership.role, "report:write") ? "role" : !source.targetEnabled ? "target_disabled" : source.result.assertions.every((item) => item.passed) ? "source_passed" : null;
    const entries = source ? await Promise.all(candidates.slice(0, 20).map(async (run) => {
      let path: string | null = null;
      try { await validateVerification(ctx, run); path = run.plan.path; } catch { /* Withhold invalid context even in metadata rows. */ }
      return { runId: run._id, status: run.status, requestedAt: run._creationTime, path };
    })) : [];
    return { teamId, runId, sourceRunId, source, canRequest: requestBlock === null, requestBlock, entries, hasMore: source !== null && candidates.length > 20, comparison };
  },
});
