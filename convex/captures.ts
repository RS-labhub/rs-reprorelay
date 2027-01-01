import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { can } from "../src/lib/domain/permissions";
import { buildPlan, publicOrigin, type ReproductionPlan } from "../src/lib/domain/plan";
import { plan as planValidator } from "./validators";
import { capturePlan, captureVisible, liveCapturePlan, sameCapturePlan } from "./lib/captures";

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
      requestId: args.requestId, createdAt, expiresAt, state: "quarantined", plan, uploadedBy: identity.subject,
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
    if (!args.reviewedDeletion || record.state === "deleted") throw new ConvexError("INVALID_CAPTURE_REVIEW");
    await ctx.db.patch("captures", record._id, { state: "deleted", plan: undefined, deletedAt: Date.now(), deletionReason: "manual" });
    await audit(ctx, args.teamId, identity.subject, "capture.deleted", record._id);
  },
});

export const expire = internalMutation({
  args: { captureId: v.id("captures") },
  handler: async (ctx, { captureId }) => {
    const record = await ctx.db.get("captures", captureId);
    if (!record || record.state === "deleted" || record.expiresAt > Date.now()) return;
    await ctx.db.patch("captures", record._id, { state: "deleted", plan: undefined, deletedAt: Date.now(), deletionReason: "expired" });
    await audit(ctx, record.teamId, "system:capture_retention", "capture.expired", record._id);
  },
});

type CaptureEntry = {
  captureId: Id<"captures">; reportId: Id<"reports">; origin: string; format: "reporter_steps"; state: Doc<"captures">["state"];
  createdAt: number; expiresAt: number; deletedAt: number | null; deletionReason: "manual" | "expired" | null;
  sharedAt: number | null; canRead: boolean; canReview: boolean; canDelete: boolean; canRequest: boolean;
  linkedRuns: { runId: Id<"runs">; status: Doc<"runs">["status"] }[]; hasMoreRuns: boolean; omittedRuns: boolean;
};
type CaptureHistory = { teamId: Id<"teams">; reportId: Id<"reports">; entries: CaptureEntry[]; hasMore: boolean; omittedEntries: boolean };
type CaptureContent = { teamId: Id<"teams">; reportId: Id<"reports">; captureId: Id<"captures">; format: "reporter_steps"; state: "quarantined" | "shared"; expiresAt: number; plan: ReproductionPlan };

async function historyContext(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, reportId: Id<"reports">) {
  const current = await requirePermission(ctx, teamId, "read");
  const report = await ctx.db.get("reports", reportId);
  const target = report?.teamId === teamId ? await ctx.db.get("targets", report.targetId) : null;
  if (!report || report.teamId !== teamId || !target || target.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  return { ...current, report, target };
}

async function originalUploader(ctx: QueryCtx | MutationCtx, record: Doc<"captures">): Promise<string | undefined> {
  if (record.uploadedBy !== undefined) return record.uploadedBy;
  const membership = await ctx.db.get("memberships", record.uploaderMembershipId);
  return membership?.teamId === record.teamId ? membership.subject : undefined;
}

export const history = query({
  args: { teamId: v.id("teams"), reportId: v.id("reports") },
  handler: async (ctx, { teamId, reportId }): Promise<CaptureHistory> => {
    const { membership, identity, target } = await historyContext(ctx, teamId, reportId);
    const records = await ctx.db.query("captures").withIndex("by_team_report", q => q.eq("teamId", teamId).eq("reportId", reportId)).order("desc").take(21);
    const window = records.slice(0, 20);
    const related = window.filter(record => record.targetId === target._id);
    const entries = await Promise.all(related.filter(record => captureVisible(record, membership)).map(async (record): Promise<CaptureEntry> => {
      let valid = false;
      try { capturePlan(record, target.origin); valid = true; } catch { /* Metadata never supplies steps. */ }
      const uploader = await originalUploader(ctx, record);
      const candidates = await ctx.db.query("runs").withIndex("by_team_capture", q => q.eq("teamId", teamId).eq("captureId", record._id)).order("desc").take(11);
      const linkedRuns = candidates.slice(0, 10).filter(run => {
        if (run.teamId !== teamId || run.reportId !== reportId || run.targetId !== target._id || run.plan.origin !== target.origin) return false;
        try { buildPlan(run.plan); return !record.plan || sameCapturePlan(run.plan, record.plan); } catch { return false; }
      }).map(run => ({ runId: run._id, status: run.status }));
      return {
        captureId: record._id, reportId, origin: target.origin, format: "reporter_steps", state: record.state,
        createdAt: record.createdAt, expiresAt: record.expiresAt, sharedAt: record.sharedAt ?? null,
        deletedAt: record.deletedAt ?? null, deletionReason: record.deletionReason ?? null,
        canRead: valid,
        canReview: valid && record.state === "quarantined" && can(membership.role, "evidence:review") && !!uploader && uploader !== identity.subject,
        canDelete: record.state !== "deleted" && (can(membership.role, "evidence:review") || record.uploaderMembershipId === membership._id && can(membership.role, "report:write")),
        canRequest: valid && record.state === "shared" && target.enabled && can(membership.role, "report:write"),
        linkedRuns, hasMoreRuns: candidates.length > 10, omittedRuns: linkedRuns.length < Math.min(10, candidates.length),
      };
    }));
    return { teamId, reportId, entries, hasMore: records.length > 20, omittedEntries: related.length !== window.length };
  },
});

export const read = mutation({
  args: { teamId: v.id("teams"), reportId: v.id("reports"), captureId: v.id("captures") },
  handler: async (ctx, { teamId, reportId, captureId }): Promise<CaptureContent> => {
    const { membership, identity, target } = await historyContext(ctx, teamId, reportId);
    const record = await ctx.db.get("captures", captureId);
    if (!record || record.teamId !== teamId || record.reportId !== reportId || record.targetId !== target._id) throw new ConvexError("NOT_FOUND");
    if (!captureVisible(record, membership)) throw new ConvexError("FORBIDDEN");
    const plan = liveCapturePlan(record, target.origin);
    if (record.state === "deleted") throw new ConvexError("CAPTURE_UNAVAILABLE");
    await audit(ctx, teamId, identity.subject, "capture.read", captureId);
    return { teamId, reportId, captureId, format: "reporter_steps", state: record.state, expiresAt: record.expiresAt, plan };
  },
});

export const reviewAndShare = mutation({
  args: { teamId: v.id("teams"), reportId: v.id("reports"), captureId: v.id("captures"), reviewedPlan: planValidator, reviewedForSensitiveData: v.boolean(), shareWithTeam: v.boolean() },
  handler: async (ctx, args): Promise<void> => {
    const { identity } = await requirePermission(ctx, args.teamId, "evidence:review");
    const { target } = await historyContext(ctx, args.teamId, args.reportId);
    const record = await ctx.db.get("captures", args.captureId);
    if (!record || record.teamId !== args.teamId || record.reportId !== args.reportId || record.targetId !== target._id) throw new ConvexError("NOT_FOUND");
    const plan = liveCapturePlan(record, target.origin);
    if (record.state !== "quarantined") throw new ConvexError("CAPTURE_CHANGED");
    const uploader = await originalUploader(ctx, record);
    if (!uploader) throw new ConvexError("CAPTURE_UNAVAILABLE");
    if (uploader === identity.subject) throw new ConvexError("INDEPENDENT_REVIEW_REQUIRED");
    if (!args.reviewedForSensitiveData || !args.shareWithTeam) throw new ConvexError("INVALID_CAPTURE_REVIEW");
    let exact = false;
    try { exact = sameCapturePlan(plan, buildPlan(args.reviewedPlan)); } catch { /* Reject altered review context. */ }
    if (!exact) throw new ConvexError("CAPTURE_CHANGED");
    await ctx.db.patch("captures", record._id, { state: "shared", reviewedBy: identity.subject, sharedAt: Date.now() });
    await audit(ctx, args.teamId, identity.subject, "capture.shared", record._id);
  },
});
