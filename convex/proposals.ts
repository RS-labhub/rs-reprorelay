import { v, ConvexError, type Infer } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, bounded, requirePermission } from "./lib/auth";
import { plan, runResult } from "./validators";
import { buildPlan, validateResult } from "../src/lib/domain/plan";
import { can, type Role } from "../src/lib/domain/permissions";
import { proposalSnapshotKey, validProposalText } from "../src/lib/domain/proposal-review";

const decision = v.union(v.literal("accepted"), v.literal("rejected"));
const status = v.union(v.literal("pending_review"), v.literal("accepted"), v.literal("rejected"));
const snapshotValidator = v.object({
  baseCommit: v.string(), summary: v.string(), diff: v.string(),
  reportId: v.id("reports"), reportTitle: v.string(), reportDescription: v.string(),
  targetId: v.id("targets"), targetName: v.string(), targetOrigin: v.string(), targetEnabled: v.boolean(), plan, result: runResult,
});
type Snapshot = Infer<typeof snapshotValidator>;
const entryValidator = v.object({
  teamId: v.id("teams"), runId: v.id("runs"), proposalId: v.id("patchProposals"), status,
  createdAt: v.number(), proposedBy: v.string(), summary: v.union(v.string(), v.null()), baseCommit: v.union(v.string(), v.null()),
  reviewedBy: v.union(v.string(), v.null()), reviewedAt: v.union(v.number(), v.null()), canReview: v.boolean(),
  reviewBlock: v.union(v.literal("role"), v.literal("self"), v.literal("already_reviewed"), v.literal("invalid_record"), v.null()),
  applicationState: v.literal("not_applied_by_app"),
});
type Entry = Infer<typeof entryValidator>;

function boundedContext(value: string, maximum: number): boolean { return Boolean(value.trim()) && value.length <= maximum; }
async function evidenceContext(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, runId: Id<"runs">): Promise<Omit<Snapshot, "baseCommit" | "summary" | "diff">> {
  const run = await ctx.db.get("runs", runId);
  if (!run || run.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  if (run.status !== "completed" || !report || report.teamId !== teamId || !target || target.teamId !== teamId || report.targetId !== target._id || run.plan.origin !== target.origin || !run.result || !boundedContext(report.title, 160) || !boundedContext(report.description, 4000) || !boundedContext(target.name, 80)) throw new ConvexError("INVALID_PROPOSAL_CONTEXT");
  try {
    const plan = buildPlan(run.plan);
    const result = validateResult(plan, run.result);
    return { reportId: report._id, reportTitle: report.title, reportDescription: report.description, targetId: target._id, targetName: target.name, targetOrigin: target.origin, targetEnabled: target.enabled, plan, result };
  } catch { throw new ConvexError("INVALID_PROPOSAL_CONTEXT"); }
}

function validRecord(proposal: Doc<"patchProposals">): boolean {
  const history = proposal.status === "pending_review" ? proposal.reviewedBy === undefined && proposal.reviewedAt === undefined : Boolean(proposal.reviewedBy?.trim()) && proposal.reviewedBy !== proposal.proposedBy && Number.isFinite(proposal.reviewedAt) && proposal.reviewedAt! >= 0;
  return validProposalText(proposal) && boundedContext(proposal.proposedBy, 160) && history;
}

function entry(proposal: Doc<"patchProposals">, subject: string, role: Role): Entry {
  const valid = validRecord(proposal);
  const reviewBlock: Entry["reviewBlock"] = !valid ? "invalid_record" : proposal.status !== "pending_review" ? "already_reviewed" : !can(role, "proposal:review") ? "role" : proposal.proposedBy === subject ? "self" : null;
  return {
    teamId: proposal.teamId, runId: proposal.runId, proposalId: proposal._id, status: proposal.status,
    createdAt: proposal._creationTime, proposedBy: proposal.proposedBy, summary: valid ? proposal.summary : null, baseCommit: valid ? proposal.baseCommit : null,
    reviewedBy: valid ? proposal.reviewedBy ?? null : null, reviewedAt: valid ? proposal.reviewedAt ?? null : null,
    canReview: reviewBlock === null, reviewBlock, applicationState: "not_applied_by_app",
  };
}

export const create = mutation({
  args: { runId: v.id("runs"), baseCommit: v.string(), summary: v.string(), diff: v.string() },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "report:write");
    if (run.status !== "completed") throw new ConvexError("EVIDENCE_REQUIRED");
    if (!/^[a-f0-9]{40}$/.test(args.baseCommit)) throw new ConvexError("FULL_BASE_COMMIT_REQUIRED");
    const id = await ctx.db.insert("patchProposals", { teamId: run.teamId, runId: run._id, proposedBy: identity.subject, baseCommit: args.baseCommit, summary: bounded(args.summary, 2000, "SUMMARY"), diff: bounded(args.diff, 50000, "DIFF"), status: "pending_review" });
    await audit(ctx, run.teamId, identity.subject, "proposal.created", id);
    return id;
  },
});

export const review = mutation({
  args: { teamId: v.id("teams"), runId: v.id("runs"), proposalId: v.id("patchProposals"), decision, reviewedAsInert: v.boolean(), expectedSnapshot: snapshotValidator },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const { identity } = await requirePermission(ctx, args.teamId, "proposal:review");
    const proposal = await ctx.db.get("patchProposals", args.proposalId);
    if (!proposal || proposal.teamId !== args.teamId || proposal.runId !== args.runId) throw new ConvexError("NOT_FOUND");
    if (proposal.status !== "pending_review") throw new ConvexError("INVALID_STATE");
    if (proposal.proposedBy === identity.subject) throw new ConvexError("INDEPENDENT_REVIEW_REQUIRED");
    if (!args.reviewedAsInert) throw new ConvexError("EXPLICIT_PROPOSAL_REVIEW_REQUIRED");
    if (!validRecord(proposal)) throw new ConvexError("INVALID_PROPOSAL_RECORD");
    const context = await evidenceContext(ctx, args.teamId, args.runId);
    const current: Snapshot = { baseCommit: proposal.baseCommit, summary: proposal.summary, diff: proposal.diff, ...context };
    try {
      if (proposalSnapshotKey(args.expectedSnapshot) !== proposalSnapshotKey(current)) throw new Error();
    } catch { throw new ConvexError("PROPOSAL_CHANGED"); }
    await ctx.db.patch("patchProposals", proposal._id, { status: args.decision, reviewedBy: identity.subject, reviewedAt: Date.now() });
    await audit(ctx, proposal.teamId, identity.subject, `proposal.${args.decision}`, proposal._id);
    // Accepted means reviewed, NEVER applied or merged.
    return null;
  },
});

export const forRun = query({
  args: { teamId: v.id("teams"), runId: v.id("runs") },
  returns: v.object({ teamId: v.id("teams"), runId: v.id("runs"), entries: v.array(entryValidator), hasMore: v.boolean() }),
  handler: async (ctx, { teamId, runId }): Promise<{ teamId: Id<"teams">; runId: Id<"runs">; entries: Entry[]; hasMore: boolean }> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    await evidenceContext(ctx, teamId, runId);
    const records = await ctx.db.query("patchProposals").withIndex("by_team_run", (q) => q.eq("teamId", teamId).eq("runId", runId)).order("desc").take(51);
    return { teamId, runId, entries: records.slice(0, 50).map((record) => entry(record, identity.subject, membership.role)), hasMore: records.length > 50 };
  },
});

export const inspect = query({
  args: { teamId: v.id("teams"), runId: v.id("runs"), proposalId: v.id("patchProposals") },
  returns: v.object({ proposal: entryValidator, snapshot: v.union(snapshotValidator, v.null()) }),
  handler: async (ctx, { teamId, runId, proposalId }): Promise<{ proposal: Entry; snapshot: Snapshot | null }> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    const proposal = await ctx.db.get("patchProposals", proposalId);
    if (!proposal || proposal.teamId !== teamId || proposal.runId !== runId) throw new ConvexError("NOT_FOUND");
    const context = await evidenceContext(ctx, teamId, runId);
    return { proposal: entry(proposal, identity.subject, membership.role), snapshot: validRecord(proposal) ? { baseCommit: proposal.baseCommit, summary: proposal.summary, diff: proposal.diff, ...context } : null };
  },
});

export const list = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    return ctx.db.query("patchProposals").withIndex("by_team", (q) => q.eq("teamId", teamId)).order("desc").take(100);
  },
});
