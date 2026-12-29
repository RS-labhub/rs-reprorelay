import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { audit, bounded, requirePermission } from "./lib/auth";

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
    return { report, runs };
  },
});
