import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { audit, bounded, requirePermission } from "./lib/auth";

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
  args: { proposalId: v.id("patchProposals"), decision: v.union(v.literal("accepted"), v.literal("rejected")) },
  handler: async (ctx, args) => {
    const proposal = await ctx.db.get("patchProposals", args.proposalId);
    if (!proposal) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, proposal.teamId, "proposal:review");
    if (proposal.status !== "pending_review") throw new ConvexError("INVALID_STATE");
    if (proposal.proposedBy === identity.subject) throw new ConvexError("INDEPENDENT_APPROVAL_REQUIRED");
    await ctx.db.patch("patchProposals", proposal._id, { status: args.decision, reviewedBy: identity.subject, reviewedAt: Date.now() });
    await audit(ctx, proposal.teamId, identity.subject, `proposal.${args.decision}`, proposal._id);
    // Accepted means reviewed, NEVER applied or merged.
  },
});

export const list = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    return ctx.db.query("patchProposals").withIndex("by_team", (q) => q.eq("teamId", teamId)).order("desc").take(100);
  },
});
