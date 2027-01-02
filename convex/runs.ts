import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { action, failureCode, runResult, runStatus } from "./validators";
import { buildPlan, validateResult } from "../src/lib/domain/plan";
import { can } from "../src/lib/domain/permissions";
import { inspectObservation, lifecycleEvents, needsAttention, type RunEventKind, type RunObservation, type RunHistoryFilter } from "../src/lib/domain/run-inspection";
import { validateVerification } from "./lib/verification";
import { notifyRunIssue } from "./lib/notifications";
import { liveCapturePlan, sameCapturePlan } from "./lib/captures";
import { authorizedWorker, claimWorker, finishWorker } from "./lib/dispatch";
import { spendingAdmission, teamSpending, type SpendingBlock } from "./lib/spending";
import { TEAM_LIFETIME_BUDGET_MICROS, validReservedSpending } from "../src/lib/domain/spending";
import { expireRun } from "./lib/runRecovery";
import { internal } from "./_generated/api";

const LEASE_MS = 5 * 60 * 1000;
const CLAIM_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_TEAM_CLAIMS = 5;
const APPROVAL_FRESHNESS_MS = 30 * 60 * 1000;
type ClaimedRun = Doc<"runs"> & { status: "running"; claimedBy: string; leaseUntil: number };
type ExecutionBlock = "role" | "approval_required" | "not_queued" | "invalid_context" | "target_disabled" | "approval_stale" | "approver_unavailable" | "team_busy" | "claim_limit" | SpendingBlock;
type ExecutionReadiness = { teamId: Id<"teams">; runId: Id<"runs">; status: Doc<"runs">["status"]; checkedAt: number; block: ExecutionBlock | null; canExecute: boolean };

async function runClaimBlock(ctx: QueryCtx | MutationCtx, run: Doc<"runs">, now: number): Promise<ExecutionBlock | null> {
  if (run.status === "awaiting_approval") return "approval_required";
  if (run.status !== "queued") return "not_queued";
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  if (!report || !target || report.teamId !== run.teamId || target.teamId !== run.teamId || report.targetId !== target._id || run.plan.origin !== target.origin) return "invalid_context";
  try { buildPlan(run.plan); await validateVerification(ctx, run); } catch { return "invalid_context"; }
  if (!target.enabled) return "target_disabled";
  if (run.recordVideo && !run.videoApproved) return "invalid_context";
  if (!run.approvedBy?.trim() || run.approvedBy === run.requestedBy) return "approver_unavailable";
  const approvedAt = run.approvedAt;
  if (typeof approvedAt !== "number" || !Number.isSafeInteger(approvedAt) || approvedAt < 0 || approvedAt > now || now - approvedAt > APPROVAL_FRESHNESS_MS) return "approval_stale";
  const approver = await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", run.teamId).eq("subject", run.approvedBy!)).unique();
  if (!approver || approver.retainedForDeletion || !can(approver.role, "run:approve")) return "approver_unavailable";
  return null;
}

async function teamClaimBlock(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, now: number): Promise<"team_busy" | "claim_limit" | null> {
  // An elapsed lease keeps the slot until a separate authorized reconciliation records a transition.
  const running = await ctx.db.query("runs").withIndex("by_team_status", q => q.eq("teamId", teamId).eq("status", "running")).first();
  if (running) return "team_busy";
  for (const state of ["creating", "active"] as const) {
    const unresolved = await ctx.db.query("runs").withIndex("by_team_session", q => q.eq("teamId", teamId).eq("browserSession.state", state)).first();
    if (unresolved) return "team_busy";
  }
  const recentClaims = await ctx.db.query("events").withIndex("by_team_kind_at", q => q.eq("teamId", teamId).eq("kind", "run.claimed").gt("at", now - CLAIM_WINDOW_MS)).order("desc").take(MAX_TEAM_CLAIMS);
  return recentClaims[MAX_TEAM_CLAIMS - 1] ? "claim_limit" : null;
}

export const execution = query({
  args: { teamId: v.id("teams"), runId: v.id("runs"), checkedAt: v.number() },
  handler: async (ctx, { teamId, runId, checkedAt }): Promise<ExecutionReadiness> => {
    const { membership } = await requirePermission(ctx, teamId, "read");
    const run = await ctx.db.get("runs", runId);
    if (!run || run.teamId !== teamId) throw new ConvexError("NOT_FOUND");
    if (!Number.isSafeInteger(checkedAt) || checkedAt < 0 || checkedAt > 8_640_000_000_000_000) throw new ConvexError("INVALID_REQUEST");
    // Client time makes this a refreshable advisory snapshot, never claim authority or worker presence.
    // claimNext independently rechecks every boundary with the mutation's authoritative clock.
    const block = !can(membership.role, "run:execute") ? "role" : await runClaimBlock(ctx, run, checkedAt) ?? await teamClaimBlock(ctx, teamId, checkedAt) ?? await teamSpending(ctx, teamId, checkedAt);
    return { teamId, runId, status: run.status, checkedAt, block, canExecute: block === null };
  },
});

export const spending = query({
  args: { teamId: v.id("teams") },
  returns: v.object({ teamId: v.id("teams"), currency: v.literal("USD"), limitMicros: v.number(), reservedMicros: v.union(v.number(), v.null()), remainingMicros: v.union(v.number(), v.null()) }),
  handler: async (ctx, { teamId }): Promise<{ teamId: Id<"teams">; currency: "USD"; limitMicros: number; reservedMicros: number | null; remainingMicros: number | null }> => {
    await requirePermission(ctx, teamId, "read");
    const team = await ctx.db.get("teams", teamId);
    const reservedMicros = validReservedSpending(team?.spendingReservedMicros) ? team.spendingReservedMicros : null;
    return { teamId, currency: "USD", limitMicros: TEAM_LIFETIME_BUDGET_MICROS, reservedMicros, remainingMicros: reservedMicros === null ? null : TEAM_LIFETIME_BUDGET_MICROS - reservedMicros };
  },
});

const spendingEntry = v.object({
  runId: v.id("runs"), teamId: v.id("teams"), status: runStatus,
  reportTitle: v.union(v.string(), v.null()), targetName: v.union(v.string(), v.null()),
  amountMicros: v.union(v.number(), v.null()), reservedAt: v.union(v.number(), v.null()),
});
type SpendingEntry = { runId: Id<"runs">; teamId: Id<"teams">; status: Doc<"runs">["status"]; reportTitle: string | null; targetName: string | null; amountMicros: number | null; reservedAt: number | null };

export const spendingHistory = query({
  args: { teamId: v.id("teams"), cursor: v.union(v.string(), v.null()) },
  returns: v.object({ teamId: v.id("teams"), page: v.array(spendingEntry), isDone: v.boolean(), continueCursor: v.string() }),
  handler: async (ctx, { teamId, cursor }): Promise<{ teamId: Id<"teams">; page: SpendingEntry[]; isDone: boolean; continueCursor: string }> => {
    await requirePermission(ctx, teamId, "read");
    if (cursor !== null && cursor.length > 4096) throw new ConvexError("INVALID_REQUEST");
    const result = await ctx.db.query("runs").withIndex("by_team", q => q.eq("teamId", teamId)).order("desc")
      .paginate({ cursor, numItems: 25, maximumRowsRead: 25, maximumBytesRead: 500_000 });
    const page = await Promise.all(result.page.filter(run => run.spendingReservation !== undefined).map(async (run): Promise<SpendingEntry> => {
      const reservation = run.spendingReservation!;
      const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
      const joined = report?.teamId === teamId && target?.teamId === teamId && report.targetId === target._id;
      return {
        runId: run._id, teamId, status: run.status,
        reportTitle: joined ? report.title.slice(0, 200) : null,
        targetName: joined ? target.name.slice(0, 200) : null,
        amountMicros: validReservedSpending(reservation.amountMicros) && reservation.amountMicros > 0 ? reservation.amountMicros : null,
        reservedAt: Number.isSafeInteger(reservation.reservedAt) && reservation.reservedAt > 0 && reservation.reservedAt <= 8_640_000_000_000_000 ? reservation.reservedAt : null,
      };
    }));
    return { teamId, page, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

async function enabledTarget(ctx: MutationCtx, targetId: Id<"targets">, teamId: Id<"teams">) {
  const target = await ctx.db.get("targets", targetId);
  if (!target || target.teamId !== teamId || !target.enabled) throw new ConvexError("TARGET_DISABLED");
  return target;
}

export const request = mutation({
  args: { reportId: v.id("reports"), path: v.string(), actions: v.array(action), captureId: v.optional(v.id("captures")), recordVideo: v.optional(v.boolean()), videoSafeTarget: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const report = await ctx.db.get("reports", args.reportId);
    if (!report) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, report.teamId, "report:write");
    const target = await enabledTarget(ctx, report.targetId, report.teamId);
    const plan = buildPlan({ version: 1, origin: target.origin, path: args.path, actions: args.actions });
    if ((args.recordVideo || args.videoSafeTarget) && !(args.recordVideo && args.videoSafeTarget)) throw new ConvexError("VIDEO_CONSENT_REQUIRED");
    if (args.captureId) {
      const capture = await ctx.db.get("captures", args.captureId);
      if (!capture || capture.teamId !== report.teamId || capture.reportId !== report._id || capture.targetId !== target._id) throw new ConvexError("NOT_FOUND");
      const source = liveCapturePlan(capture, target.origin);
      if (capture.state !== "shared") throw new ConvexError("CAPTURE_NOT_SHARED");
      if (!sameCapturePlan(plan, source)) throw new ConvexError("CAPTURE_CHANGED");
    }
    const id = await ctx.db.insert("runs", { teamId: report.teamId, reportId: report._id, targetId: target._id, plan, status: "awaiting_approval", requestedBy: identity.subject, ...(args.captureId ? { captureId: args.captureId } : {}), ...(args.recordVideo ? { recordVideo: true as const } : {}) });
    await audit(ctx, report.teamId, identity.subject, "run.requested", id);
    return id;
  },
});

export const approve = mutation({
  args: { runId: v.id("runs"), approveVideo: v.optional(v.boolean()) },
  handler: async (ctx, { runId, approveVideo }) => {
    const run = await ctx.db.get("runs", runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:approve");
    if (run.status !== "awaiting_approval") throw new ConvexError("INVALID_STATE");
    if (run.requestedBy === identity.subject) throw new ConvexError("INDEPENDENT_APPROVAL_REQUIRED");
    if (Boolean(run.recordVideo) !== Boolean(approveVideo)) throw new ConvexError("VIDEO_APPROVAL_REQUIRED");
    await enabledTarget(ctx, run.targetId, run.teamId);
    await validateVerification(ctx, run);
    await ctx.db.patch("runs", runId, { status: "queued", approvedBy: identity.subject, approvedAt: Date.now(), ...(run.recordVideo ? { videoApproved: true as const } : {}) });
    await audit(ctx, run.teamId, identity.subject, "run.approved", runId);
  },
});

export const claimNext = mutation({
  args: { teamId: v.id("teams"), runId: v.optional(v.id("runs")), workerId: v.optional(v.id("workers")), recordingSupported: v.optional(v.boolean()) },
  handler: async (ctx, { teamId, runId, workerId, recordingSupported }): Promise<ClaimedRun | null> => {
    const { identity } = await requirePermission(ctx, teamId, "run:execute");
    const now = Date.now();
    const worker = workerId ? await claimWorker(ctx, workerId, teamId) : null;
    if (worker?.activeRunId) return null;
    const selected = runId ? await ctx.db.get("runs", runId) : null;
    if (runId && (!selected || selected.teamId !== teamId)) throw new ConvexError("NOT_FOUND");
    if (await teamClaimBlock(ctx, teamId, now)) return null;
    const team = await ctx.db.get("teams", teamId);
    if (!team) return null;
    const admission = spendingAdmission(team, now);
    if (!admission.reservation) return null;
    // Exact selection never falls back to a different run, even outside the generic queue window.
    const candidates = selected ? [selected] : await ctx.db.query("runs").withIndex("by_team_status", q => q.eq("teamId", teamId).eq("status", "queued")).take(20);
    for (const run of candidates) {
      if (run.recordVideo && (!recordingSupported || !runId)) continue;
      if (await runClaimBlock(ctx, run, now)) continue;
      // Keep reservations after every outcome, including uncertain execution. No refunds or resets.
      const spendingReservation = admission.reservation;
      const leaseUntil = now + LEASE_MS;
      await ctx.scheduler.runAt(leaseUntil, internal.recovery.expireLease, { runId: run._id, leaseUntil });
      const dispatch = workerId ? { workerId, progress: { stage: "claimed" as const, at: now } } : {};
      await ctx.db.patch("teams", teamId, { spendingReservedMicros: admission.totalReservedMicros });
      await ctx.db.patch("runs", run._id, { status: "running", claimedBy: identity.subject, leaseUntil, spendingReservation, ...dispatch });
      if (worker) await ctx.db.patch("workers", worker._id, { state: "busy", activeRunId: run._id, claims: worker.claims + 1, lastSeenAt: now });
      await audit(ctx, teamId, identity.subject, "run.claimed", run._id);
      return { ...run, status: "running" as const, claimedBy: identity.subject, leaseUntil, spendingReservation, ...dispatch };
    }
    return null;
  },
});

export const complete = mutation({
  args: { runId: v.id("runs"), result: runResult, workerId: v.optional(v.id("workers")) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:execute");
    if (run.workerId !== args.workerId) throw new ConvexError("INVALID_LEASE");
    if (args.workerId) {
      const worker = await authorizedWorker(ctx, args.workerId);
      if (worker.expiresAt <= Date.now() || worker.activeRunId !== run._id || run.progress?.stage !== "recording") throw new ConvexError("INVALID_LEASE");
    }
    if (run.status !== "running" || run.claimedBy !== identity.subject || !run.leaseUntil || run.leaseUntil <= Date.now()) throw new ConvexError("INVALID_LEASE");
    if (run.browserSession && run.browserSession.state !== "closed") throw new ConvexError("SESSION_UNRESOLVED");
    await enabledTarget(ctx, run.targetId, run.teamId);
    await validateVerification(ctx, run);
    const result = validateResult(run.plan, args.result);
    const completedAt = Date.now();
    await ctx.db.patch("runs", run._id, { status: "completed", result, completedAt });
    await finishWorker(ctx, run, true);
    await audit(ctx, run.teamId, identity.subject, "run.completed", run._id);
    await notifyRunIssue(ctx, { ...run, status: "completed", result, completedAt });
  },
});

export const fail = mutation({
  args: { runId: v.id("runs"), failureCode, workerId: v.optional(v.id("workers")) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:execute");
    if (run.workerId !== args.workerId) throw new ConvexError("INVALID_LEASE");
    if (args.workerId) await authorizedWorker(ctx, args.workerId);
    if (run.status !== "running" || run.claimedBy !== identity.subject) throw new ConvexError("INVALID_LEASE");
    const completedAt = Date.now();
    await ctx.db.patch("runs", run._id, { status: "failed", failureCode: args.failureCode, completedAt });
    await finishWorker(ctx, run, false);
    await audit(ctx, run.teamId, identity.subject, "run.failed", run._id);
    await notifyRunIssue(ctx, { ...run, status: "failed", failureCode: args.failureCode, completedAt });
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
    await expireRun(ctx, run, identity.subject);
  },
});

export const get = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const run = await ctx.db.get("runs", runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    await requirePermission(ctx, run.teamId, "read");
    const { browserSession, ...visible } = run;
    void browserSession;
    return visible;
  },
});

type QueueStatus = "awaiting_approval" | "queued";
type QueueEntry = {
  runId: Id<"runs">;
  teamId: Id<"teams">;
  status: QueueStatus;
  requestedAt: number;
  requestedBy: string;
  requestedByCurrentUser: boolean;
  approvedBy: string | null;
  approvedAt: number | null;
  verificationSourceRunId?: Id<"runs">;
  recordVideo?: true;
  report: { title: string; description: string } | null;
  target: { name: string; origin: string; enabled: boolean } | null;
  plan: Doc<"runs">["plan"] | null;
  canApprove: boolean;
  canCancel: boolean;
  approvalBlock: "role" | "self" | "target_disabled" | "invalid_context" | "already_approved" | null;
};
type QueueData = { canManage: boolean; awaiting: QueueEntry[]; queued: QueueEntry[]; hasMoreAwaiting: boolean; hasMoreQueued: boolean };

async function queueEntry(ctx: QueryCtx, run: Doc<"runs">, status: QueueStatus, teamId: Id<"teams">, subject: string, canManage: boolean): Promise<QueueEntry> {
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  let plan: QueueEntry["plan"] = null;
  const related = run.teamId === teamId && report?.teamId === teamId && target?.teamId === teamId && report.targetId === target._id && run.plan.origin === target.origin;
  if (related) {
    try { await validateVerification(ctx, run); plan = buildPlan(run.plan); } catch { /* Invalid persisted plans are not reviewable through this boundary. */ }
  }
  const requestedByCurrentUser = run.requestedBy === subject;
  const approvalBlock: QueueEntry["approvalBlock"] = !plan ? "invalid_context" : !canManage ? "role" : status === "queued" ? "already_approved" : requestedByCurrentUser ? "self" : !target?.enabled ? "target_disabled" : null;
  return {
    runId: run._id, teamId, status, requestedAt: run._creationTime, requestedBy: run.requestedBy, requestedByCurrentUser,
    approvedBy: run.approvedBy ?? null, approvedAt: run.approvedAt ?? null,
    report: plan && report ? { title: report.title, description: report.description } : null,
    target: plan && target ? { name: target.name, origin: target.origin, enabled: target.enabled } : null,
    plan, canApprove: approvalBlock === null, canCancel: canManage, approvalBlock,
    ...(run.verification && plan ? { verificationSourceRunId: run.verification.sourceRunId } : {}),
    ...(run.recordVideo ? { recordVideo: true as const } : {}),
  };
}

export const queue = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }): Promise<QueueData> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    const canManage = can(membership.role, "run:approve");
    const [awaiting, queued] = await Promise.all([
      ctx.db.query("runs").withIndex("by_team_status", (q) => q.eq("teamId", teamId).eq("status", "awaiting_approval")).order("asc").take(51),
      ctx.db.query("runs").withIndex("by_team_status", (q) => q.eq("teamId", teamId).eq("status", "queued")).order("asc").take(51),
    ]);
    const [awaitingEntries, queuedEntries] = await Promise.all([
      Promise.all(awaiting.slice(0, 50).map((run) => queueEntry(ctx, run, "awaiting_approval", teamId, identity.subject, canManage))),
      Promise.all(queued.slice(0, 50).map((run) => queueEntry(ctx, run, "queued", teamId, identity.subject, canManage))),
    ]);
    return {
      canManage,
      awaiting: awaitingEntries,
      queued: queuedEntries,
      hasMoreAwaiting: awaiting.length > 50,
      hasMoreQueued: queued.length > 50,
    };
  },
});

type InspectedRun = {
  recordVideo?: true;
  runId: Id<"runs">; teamId: Id<"teams">; status: Doc<"runs">["status"];
  requestedAt: number; requestedBy: string; approvedBy: string | null; approvedAt: number | null;
  claimedBy: string | null; leaseUntil: number | null; completedAt: number | null;
  progress?: Doc<"runs">["progress"];
  report: { title: string; description: string } | null;
  target: { name: string; origin: string; enabled: boolean } | null;
  plan: Doc<"runs">["plan"] | null; observation: RunObservation;
  verificationSourceRunId?: Id<"runs">;
};
type RunHistoryEntry = Pick<InspectedRun, "runId" | "teamId" | "status" | "requestedAt" | "completedAt"> & { reportTitle: string | null; targetName: string | null; targetOrigin: string | null; observationKind: RunObservation["kind"] };
type RunHistory = { teamId: Id<"teams">; status: RunHistoryFilter; entries: RunHistoryEntry[]; hasMore: boolean };
type RunInspection = { run: InspectedRun; events: { id: Id<"events">; kind: RunEventKind; actor: string; at: number }[]; hasMoreEvents: boolean; omittedEvents: boolean };

async function inspectRecord(ctx: QueryCtx, run: Doc<"runs">): Promise<InspectedRun> {
  const [report, target] = await Promise.all([ctx.db.get("reports", run.reportId), ctx.db.get("targets", run.targetId)]);
  let plan: InspectedRun["plan"] = null;
  if (report?.teamId === run.teamId && target?.teamId === run.teamId && report.targetId === target._id && run.plan.origin === target.origin) {
    try { plan = buildPlan(run.plan); } catch { /* Withhold invalid or cross-team review context. */ }
  }
  return {
    runId: run._id, teamId: run.teamId, status: run.status, requestedAt: run._creationTime, requestedBy: run.requestedBy,
    ...(run.recordVideo ? { recordVideo: true as const } : {}),
    approvedBy: run.approvedBy ?? null, approvedAt: run.approvedAt ?? null, claimedBy: run.claimedBy ?? null,
    leaseUntil: run.leaseUntil ?? null, completedAt: run.completedAt ?? null,
    ...(plan && run.progress ? { progress: run.progress } : {}),
    report: plan && report ? { title: report.title, description: report.description } : null,
    target: plan && target ? { name: target.name, origin: target.origin, enabled: target.enabled } : null,
    plan, observation: inspectObservation({ status: run.status, plan, result: run.result, failureCode: run.failureCode }),
    ...(run.verification && plan ? { verificationSourceRunId: run.verification.sourceRunId } : {}),
  };
}

export const history = query({
  args: { teamId: v.id("teams"), status: v.union(runStatus, v.literal("needs_attention")) },
  handler: async (ctx, { teamId, status }): Promise<RunHistory> => {
    await requirePermission(ctx, teamId, "read");
    const states = status === "needs_attention" ? ["completed", "failed"] as const : [status];
    const windows = await Promise.all(states.map(state => ctx.db.query("runs").withIndex("by_team_status", (q) => q.eq("teamId", teamId).eq("status", state)).order("desc").take(51)));
    const records = windows.flatMap(window => window.slice(0, 50)).sort((a, b) => b._creationTime - a._creationTime || b._id.localeCompare(a._id));
    const entries = await Promise.all(records.map(async (record): Promise<RunHistoryEntry> => {
      const run = await inspectRecord(ctx, record);
      return { runId: run.runId, teamId, status: run.status, requestedAt: run.requestedAt, completedAt: run.completedAt, reportTitle: run.report?.title ?? null, targetName: run.target?.name ?? null, targetOrigin: run.target?.origin ?? null, observationKind: run.observation.kind };
    }));
    const matching = status === "needs_attention" ? entries.filter(entry => needsAttention(entry.status, entry.observationKind)) : entries;
    return { teamId, status, entries: matching.slice(0, 50), hasMore: windows.some(window => window.length > 50) || matching.length > 50 };
  },
});

export const inspect = query({
  args: { teamId: v.id("teams"), runId: v.id("runs") },
  handler: async (ctx, { teamId, runId }): Promise<RunInspection> => {
    await requirePermission(ctx, teamId, "read");
    const record = await ctx.db.get("runs", runId);
    if (!record || record.teamId !== teamId) throw new ConvexError("NOT_FOUND");
    const candidates = await ctx.db.query("events").withIndex("by_team_entity_at", (q) => q.eq("teamId", teamId).eq("entityId", runId)).order("desc").take(101);
    const window = candidates.slice(0, 100);
    const relevant = window.filter((event) => lifecycleEvents.some((kind) => kind === event.kind));
    return {
      run: await inspectRecord(ctx, record),
      events: relevant.reverse().map((event) => ({ id: event._id, kind: event.kind as RunEventKind, actor: event.actor, at: event.at })),
      hasMoreEvents: candidates.length > 100, omittedEvents: relevant.length !== window.length,
    };
  },
});
