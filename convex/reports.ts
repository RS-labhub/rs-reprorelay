import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { audit, bounded, requirePermission } from "./lib/auth";
import type { Doc, Id } from "./_generated/dataModel";

const reportSnapshot = v.object({ title: v.string(), description: v.string(), revision: v.number() });
function requireSnapshot(report: Doc<"reports">, expected: { title: string; description: string; revision: number }): void {
  if (!Number.isSafeInteger(expected.revision) || expected.revision < 0 || expected.revision !== (report.revision ?? 0) || expected.title !== report.title || expected.description !== report.description) throw new ConvexError("REPORT_CHANGED");
}

async function linkedHistory(ctx: QueryCtx | MutationCtx, report: Doc<"reports">): Promise<{ hasRuns: boolean; hasSessions: boolean }> {
  const [run, capture, video] = await Promise.all([
    ctx.db.query("runs").withIndex("by_report", q => q.eq("reportId", report._id)).first(),
    ctx.db.query("captures").withIndex("by_team_report", q => q.eq("teamId", report.teamId).eq("reportId", report._id)).first(),
    ctx.db.query("replayVideos").withIndex("by_team_report", q => q.eq("teamId", report.teamId).eq("reportId", report._id)).first(),
  ]);
  return { hasRuns: run !== null, hasSessions: capture !== null || video !== null };
}

export const remove = mutation({
  args: { teamId: v.id("teams"), reportId: v.id("reports"), expected: reportSnapshot, reviewedDeletion: v.boolean() },
  returns: v.id("reports"),
  handler: async (ctx, args): Promise<Id<"reports">> => {
    const { identity } = await requirePermission(ctx, args.teamId, "report:write");
    const report = await ctx.db.get("reports", args.reportId);
    if (!report || report.teamId !== args.teamId) throw new ConvexError("NOT_FOUND");
    const target = await ctx.db.get("targets", report.targetId);
    if (!target || target.teamId !== args.teamId) throw new ConvexError("NOT_FOUND");
    requireSnapshot(report, args.expected);
    if (!args.reviewedDeletion) throw new ConvexError("REPORT_DELETION_REVIEW_REQUIRED");
    const history = await linkedHistory(ctx, report);
    if (history.hasRuns || history.hasSessions) throw new ConvexError("REPORT_HAS_HISTORY");
    await ctx.db.delete("reports", report._id);
    await audit(ctx, args.teamId, identity.subject, "report.deleted", report._id);
    return report._id;
  },
});

export const update = mutation({
  args: { teamId: v.id("teams"), reportId: v.id("reports"), expected: reportSnapshot, title: v.string(), description: v.string() },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const { identity } = await requirePermission(ctx, args.teamId, "report:write");
    const report = await ctx.db.get("reports", args.reportId);
    if (!report || report.teamId !== args.teamId) throw new ConvexError("NOT_FOUND");
    const target = await ctx.db.get("targets", report.targetId);
    if (!target || target.teamId !== args.teamId) throw new ConvexError("NOT_FOUND");
    requireSnapshot(report, args.expected);
    const title = bounded(args.title, 160, "TITLE");
    const description = bounded(args.description, 4000, "DESCRIPTION");
    if (title === report.title && description === report.description) return null;
    if (!Number.isSafeInteger((report.revision ?? 0) + 1)) throw new ConvexError("REPORT_CHANGED");
    await ctx.db.patch("reports", report._id, { title, description, revision: (report.revision ?? 0) + 1 });
    await audit(ctx, args.teamId, identity.subject, "report.updated", report._id);
    return null;
  },
});

export const create = mutation({
  args: { teamId: v.id("teams"), targetId: v.id("targets"), title: v.string(), description: v.string() },
  handler: async (ctx, args) => {
    const { identity } = await requirePermission(ctx, args.teamId, "report:write");
    const target = await ctx.db.get("targets", args.targetId);
    if (!target || target.teamId !== args.teamId || !target.enabled) throw new ConvexError("INVALID_TARGET");
    const id = await ctx.db.insert("reports", { teamId: args.teamId, targetId: args.targetId, title: bounded(args.title, 160, "TITLE"), description: bounded(args.description, 4000, "DESCRIPTION"), createdBy: identity.subject });
    await audit(ctx, args.teamId, identity.subject, "report.created", id);
    return id;
  },
});

export const list = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    return ctx.db.query("reports").withIndex("by_team", (q) => q.eq("teamId", teamId)).order("desc").take(100);
  },
});

export const get = query({
  args: { reportId: v.id("reports") },
  handler: async (ctx, { reportId }) => {
    const report = await ctx.db.get("reports", reportId);
    if (!report) throw new ConvexError("NOT_FOUND");
    await requirePermission(ctx, report.teamId, "read");
    const runs = await ctx.db.query("runs").withIndex("by_report", (q) => q.eq("reportId", reportId)).order("desc").take(50);
    return { report, runs, deletion: await linkedHistory(ctx, report) };
  },
});
