import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { can } from "../src/lib/domain/permissions";
import { buildPlan, publicOrigin, type ReproductionPlan } from "../src/lib/domain/plan";
import { plan as planValidator } from "./validators";

export const CAPTURE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

async function reportContext(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, reportId: Id<"reports">) {
  const current = await requirePermission(ctx, teamId, "report:write");
  const report = await ctx.db.get("reports", reportId);
  if (!report || report.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  const target = await ctx.db.get("targets", report.targetId);
  if (!target || target.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  return { ...current, report, target };
}

export const context = query({
  args: { teamId: v.id("teams"), reportId: v.id("reports") },
  handler: async (ctx, { teamId, reportId }) => {
    const { target, membership } = await reportContext(ctx, teamId, reportId);
    const records = await ctx.db.query("captures").withIndex("by_team_report", (q) => q.eq("teamId", teamId).eq("reportId", reportId)).order("desc").take(20);
    const receipts = records.filter((record) => record.uploaderMembershipId === membership._id || can(membership.role, "evidence:review")).map((record) => ({
      captureId: record._id, state: record.state, createdAt: record.createdAt, expiresAt: record.expiresAt,
      canDelete: record.state === "quarantined",
    }));
    return {
      teamId, reportId, targetId: target._id, origin: target.origin,
      canCapture: target.enabled && target.captureEnabled === true,
      canConfigure: can(membership.role, "target:manage"), receipts,
    };
  },
});

export const configureTarget = mutation({
  args: { teamId: v.id("teams"), targetId: v.id("targets"), enabled: v.boolean(), installedAndAuthorized: v.boolean() },
  handler: async (ctx, args) => {
    const { identity } = await requirePermission(ctx, args.teamId, "target:manage");
    const target = await ctx.db.get("targets", args.targetId);
    if (!target || target.teamId !== args.teamId) throw new ConvexError("NOT_FOUND");
    if (args.enabled && (!args.installedAndAuthorized || !target.enabled)) throw new ConvexError("CAPTURE_INSTALLATION_REQUIRED");
    publicOrigin(target.origin);
    if (target.captureEnabled === args.enabled) return;
    await ctx.db.patch("targets", target._id, { captureEnabled: args.enabled });
    await audit(ctx, args.teamId, identity.subject, args.enabled ? "target.capture_enabled" : "target.capture_disabled", target._id);
  },
});

export const save = mutation({
  args: { teamId: v.id("teams"), reportId: v.id("reports"), requestId: v.string(), consentedToCapture: v.boolean(), reviewedForSensitiveData: v.boolean(), reviewedPlan: planValidator },
  handler: async (ctx, args) => {
    const { target, membership, identity } = await reportContext(ctx, args.teamId, args.reportId);
    if (!target.enabled || target.captureEnabled !== true) throw new ConvexError("CAPTURE_DISABLED");
    if (!args.consentedToCapture) throw new ConvexError("CAPTURE_CONSENT_REQUIRED");
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(args.requestId) || args.requestId.trim() !== args.requestId) throw new ConvexError("INVALID_CAPTURE_REVIEW");
    const previous = await ctx.db.query("captures").withIndex("by_team_request", (q) => q.eq("teamId", args.teamId).eq("requestId", args.requestId)).unique();
    if (previous) throw new ConvexError("CAPTURE_ALREADY_SAVED");
    const existing = await ctx.db.query("captures").withIndex("by_team_report", (q) => q.eq("teamId", args.teamId).eq("reportId", args.reportId)).take(20);
    if (existing.length >= 20) throw new ConvexError("CAPTURE_LIMIT");
    let plan: ReproductionPlan;
    try {
      if (!args.reviewedForSensitiveData) throw new Error();
      plan = buildPlan(args.reviewedPlan);
      if (plan.origin !== target.origin) throw new Error();
    }
    catch { throw new ConvexError("INVALID_CAPTURE_REVIEW"); }
    const createdAt = Date.now();
    const expiresAt = createdAt + CAPTURE_RETENTION_MS;
    const captureId = await ctx.db.insert("captures", {
      teamId: args.teamId, reportId: args.reportId, targetId: target._id, uploaderMembershipId: membership._id,
      requestId: args.requestId, createdAt, expiresAt, state: "quarantined", plan,
    });
    await audit(ctx, args.teamId, identity.subject, "capture.saved_private", captureId);
    await ctx.scheduler.runAt(expiresAt, internal.captures.expire, { captureId });
    return { captureId, teamId: args.teamId, reportId: args.reportId, expiresAt, state: "quarantined" as const };
  },
});

export const remove = mutation({
  args: { teamId: v.id("teams"), captureId: v.id("captures"), reviewedDeletion: v.boolean() },
  handler: async (ctx, args) => {
    const { identity, membership } = await requirePermission(ctx, args.teamId, "report:write");
    const record = await ctx.db.get("captures", args.captureId);
    if (!record || record.teamId !== args.teamId) throw new ConvexError("NOT_FOUND");
    if (record.uploaderMembershipId !== membership._id && !can(membership.role, "evidence:review")) throw new ConvexError("FORBIDDEN");
    if (!args.reviewedDeletion || record.state !== "quarantined") throw new ConvexError("INVALID_CAPTURE_REVIEW");
    await ctx.db.patch("captures", record._id, { state: "deleted", plan: undefined, deletedAt: Date.now(), deletionReason: "manual" });
    await audit(ctx, args.teamId, identity.subject, "capture.deleted", record._id);
  },
});

export const expire = internalMutation({
  args: { captureId: v.id("captures") },
  handler: async (ctx, { captureId }) => {
    const record = await ctx.db.get("captures", captureId);
    if (!record || record.state !== "quarantined" || record.expiresAt > Date.now()) return;
    await ctx.db.patch("captures", record._id, { state: "deleted", plan: undefined, deletedAt: Date.now(), deletionReason: "expired" });
    await audit(ctx, record.teamId, "system:capture_retention", "capture.expired", record._id);
  },
});
