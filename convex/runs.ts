import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { action, failureCode, runResult } from "./validators";
import { buildPlan, validateResult } from "../src/lib/domain/plan";

const LEASE_MS = 5 * 60 * 1000;

async function enabledTarget(ctx: MutationCtx, targetId: Id<"targets">, teamId: Id<"teams">) {
  const target = await ctx.db.get("targets", targetId);
  if (!target || target.teamId !== teamId || !target.enabled) throw new ConvexError("TARGET_DISABLED");
  return target;
}

export const request = mutation({
  args: { reportId: v.id("reports"), path: v.string(), actions: v.array(action) },
  handler: async (ctx, args) => {
    const report = await ctx.db.get("reports", args.reportId);
    if (!report) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, report.teamId, "report:write");
    const target = await enabledTarget(ctx, report.targetId, report.teamId);
    const plan = buildPlan({ version: 1, origin: target.origin, path: args.path, actions: args.actions });
    const id = await ctx.db.insert("runs", { teamId: report.teamId, reportId: report._id, targetId: target._id, plan, status: "awaiting_approval", requestedBy: identity.subject });
    await audit(ctx, report.teamId, identity.subject, "run.requested", id);
    return id;
  },
});

export const approve = mutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get("runs", runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:approve");
    if (run.status !== "awaiting_approval") throw new ConvexError("INVALID_STATE");
    if (run.requestedBy === identity.subject) throw new ConvexError("INDEPENDENT_APPROVAL_REQUIRED");
    await enabledTarget(ctx, run.targetId, run.teamId);
    await ctx.db.patch("runs", runId, { status: "queued", approvedBy: identity.subject, approvedAt: Date.now() });
    await audit(ctx, run.teamId, identity.subject, "run.approved", runId);
  },
});

export const claimNext = mutation({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    const { identity } = await requirePermission(ctx, teamId, "run:execute");
    const candidates = await ctx.db.query("runs").withIndex("by_team_status", (q) => q.eq("teamId", teamId).eq("status", "queued")).take(20);
    for (const run of candidates) {
      const target = await ctx.db.get("targets", run.targetId);
      if (!target || target.teamId !== teamId || !target.enabled) continue;
      // Re-check that the approver still has approval authority.
      const approver = await ctx.db.query("memberships").withIndex("by_team_subject", (q) => q.eq("teamId", teamId).eq("subject", run.approvedBy!)).unique();
      if (!approver || !["owner", "admin"].includes(approver.role)) continue;
      const leaseUntil = Date.now() + LEASE_MS;
      await ctx.db.patch("runs", run._id, { status: "running", claimedBy: identity.subject, leaseUntil });
      await audit(ctx, teamId, identity.subject, "run.claimed", run._id);
      return { ...run, status: "running" as const, claimedBy: identity.subject, leaseUntil };
    }
    return null;
  },
});

export const complete = mutation({
  args: { runId: v.id("runs"), result: runResult },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:execute");
    if (run.status !== "running" || run.claimedBy !== identity.subject || !run.leaseUntil || run.leaseUntil <= Date.now()) throw new ConvexError("INVALID_LEASE");
    await enabledTarget(ctx, run.targetId, run.teamId);
    const result = validateResult(run.plan, args.result);
    await ctx.db.patch("runs", run._id, { status: "completed", result, completedAt: Date.now() });
    await audit(ctx, run.teamId, identity.subject, "run.completed", run._id);
  },
});

export const fail = mutation({
  args: { runId: v.id("runs"), failureCode },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:execute");
    if (run.status !== "running" || run.claimedBy !== identity.subject) throw new ConvexError("INVALID_LEASE");
    await ctx.db.patch("runs", run._id, { status: "failed", failureCode: args.failureCode, completedAt: Date.now() });
    await audit(ctx, run.teamId, identity.subject, "run.failed", run._id);
  },
});

export const cancel = mutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get("runs", runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:approve");
    if (!["awaiting_approval", "queued"].includes(run.status)) throw new ConvexError("INVALID_STATE");
    await ctx.db.patch("runs", runId, { status: "cancelled", completedAt: Date.now() });
    await audit(ctx, run.teamId, identity.subject, "run.cancelled", runId);
  },
});

export const expire = mutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get("runs", runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:approve");
    if (run.status !== "running" || !run.leaseUntil || run.leaseUntil > Date.now()) throw new ConvexError("LEASE_NOT_EXPIRED");
    await ctx.db.patch("runs", runId, { status: "failed", failureCode: "lease_expired", completedAt: Date.now() });
    await audit(ctx, run.teamId, identity.subject, "run.expired", runId);
  },
});

export const get = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get("runs", runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    await requirePermission(ctx, run.teamId, "read");
    return run;
  },
});
