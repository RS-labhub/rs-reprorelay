import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { expireRun } from "./lib/run-recovery";
import { authorizedWorker } from "./lib/dispatch";
import { CLEANUP_RESERVATION_MS, MAX_CLEANUP_ATTEMPTS, providerSessionIdSchema, RECONCILE_BATCH_SIZE, sessionUpdateSchema } from "../src/lib/domain/session-recovery";

const scope = { teamId: v.id("teams"), runId: v.id("runs") };
export const expireLease = internalMutation({
  args: { runId: v.id("runs"), leaseUntil: v.number() },
  handler: async (ctx, { runId, leaseUntil }): Promise<void> => {
    const run = await ctx.db.get("runs", runId);
    if (!run || run.status !== "running" || run.leaseUntil !== leaseUntil || leaseUntil > Date.now()) return;
    await expireRun(ctx, run, "system:recovery");
  },
});
async function scopedRun(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, runId: Id<"runs">): Promise<Doc<"runs">> {
  const run = await ctx.db.get("runs", runId);
  if (!run || run.teamId !== teamId) throw new ConvexError("NOT_FOUND");
  return run;
}

export const session = mutation({
  args: { runId: v.id("runs"), workerId: v.optional(v.id("workers")), update: v.union(v.object({ phase: v.literal("creating") }), v.object({ phase: v.literal("created"), sessionId: v.string() }), v.object({ phase: v.literal("closed") })) },
  handler: async (ctx, { runId, workerId, update }): Promise<void> => {
    const run = await ctx.db.get("runs", runId);
    if (!run) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, run.teamId, "run:execute");
    if (run.claimedBy !== identity.subject || run.workerId !== workerId) throw new ConvexError("INVALID_LEASE");
    if (workerId) await authorizedWorker(ctx, workerId);
    if (!sessionUpdateSchema.safeParse(update).success) throw new ConvexError("INVALID_REQUEST");
    const current = run.browserSession;
    if (update.phase === "creating") {
      if (run.status !== "running" || !run.leaseUntil || run.leaseUntil <= Date.now()) throw new ConvexError("INVALID_LEASE");
      if (current) throw new ConvexError("INVALID_STATE");
      await ctx.db.patch("runs", runId, { browserSession: { state: "creating", creationAt: Date.now(), cleanupAttempts: 0 } });
    } else {
      // Late resource observations never grant permission to execute browser actions.
      if (!current || current.state === "closed" || current.cleanupAttempts > 0) throw new ConvexError("INVALID_STATE");
      if (update.phase === "created") {
        if (current.state !== "creating") throw new ConvexError("INVALID_STATE");
        await ctx.db.patch("runs", runId, { browserSession: { ...current, state: "active", sessionId: update.sessionId } });
      } else await ctx.db.patch("runs", runId, { browserSession: { ...current, state: "closed", sessionId: undefined, closedAt: Date.now(), closureSource: "worker", cleanupUncertain: false } });
    }
    await audit(ctx, run.teamId, identity.subject, `session.${update.phase}`, runId);
  },
});

export const context = query({
  args: scope,
  handler: async (ctx, { teamId, runId }) => {
    await requirePermission(ctx, teamId, "read");
    const run = await scopedRun(ctx, teamId, runId);
    const session = run.browserSession;
    return { teamId, runId, status: run.status, leaseUntil: run.leaseUntil ?? null, state: session?.state ?? "untracked", creationAt: session?.creationAt ?? null, closureSource: session?.closureSource ?? null, sessionKnown: Boolean(session?.sessionId), cleanupAttempts: session?.cleanupAttempts ?? 0, cleanupUntil: session?.cleanupUntil ?? null, cleanupUncertain: session?.cleanupUncertain ?? false };
  },
});

export const reconcileExpired = mutation({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }): Promise<{ expired: number; hasMore: boolean }> => {
    const { identity } = await requirePermission(ctx, teamId, "run:approve");
    const candidates = await ctx.db.query("runs").withIndex("by_team_status_lease", q => q.eq("teamId", teamId).eq("status", "running").gt("leaseUntil", 0).lte("leaseUntil", Date.now())).take(RECONCILE_BATCH_SIZE + 1);
    for (const run of candidates.slice(0, RECONCILE_BATCH_SIZE)) await expireRun(ctx, run, identity.subject);
    return { expired: Math.min(candidates.length, RECONCILE_BATCH_SIZE), hasMore: candidates.length > RECONCILE_BATCH_SIZE };
  },
});

export const reserveCleanup = mutation({
  args: scope,
  handler: async (ctx, { teamId, runId }): Promise<{ sessionId: string; attempt: number }> => {
    const { identity } = await requirePermission(ctx, teamId, "run:approve");
    const run = await scopedRun(ctx, teamId, runId);
    if (run.status === "running" && (!run.leaseUntil || run.leaseUntil > Date.now())) throw new ConvexError("WORKER_ACTIVE");
    if (!["running", "completed", "failed"].includes(run.status)) throw new ConvexError("INVALID_STATE");
    const session = run.browserSession;
    if (!session || session.state === "closed") throw new ConvexError("INVALID_STATE");
    if (!providerSessionIdSchema.safeParse(session.sessionId).success) throw new ConvexError("SESSION_ID_UNKNOWN");
    if (session.cleanupUntil && session.cleanupUntil > Date.now()) throw new ConvexError("CLEANUP_BUSY");
    if (session.cleanupAttempts >= MAX_CLEANUP_ATTEMPTS) throw new ConvexError("CLEANUP_LIMIT");
    if (run.status === "running") await expireRun(ctx, run, identity.subject);
    const attempt = session.cleanupAttempts + 1;
    await ctx.db.patch("runs", runId, { browserSession: { ...session, cleanupAttempts: attempt, cleanupUntil: Date.now() + CLEANUP_RESERVATION_MS, cleanupBy: identity.subject, cleanupUncertain: true } });
    await audit(ctx, teamId, identity.subject, "session.cleanup_reserved", runId);
    return { sessionId: session.sessionId!, attempt };
  },
});

export const finishCleanup = mutation({
  args: { ...scope, attempt: v.number(), closed: v.boolean() },
  handler: async (ctx, { teamId, runId, attempt, closed }): Promise<void> => {
    const { identity } = await requirePermission(ctx, teamId, "run:approve");
    const run = await scopedRun(ctx, teamId, runId);
    const session = run.browserSession;
    if (!session || session.state === "closed" || session.cleanupBy !== identity.subject || !session.cleanupUntil || session.cleanupUntil <= Date.now() || session.cleanupAttempts !== attempt) throw new ConvexError("INVALID_STATE");
    await ctx.db.patch("runs", runId, { browserSession: { ...session, ...(closed ? { state: "closed" as const, sessionId: undefined, closedAt: Date.now(), closureSource: "cleanup" as const } : {}), cleanupBy: undefined, cleanupUntil: undefined, cleanupUncertain: !closed } });
    await audit(ctx, teamId, identity.subject, closed ? "session.closed" : "session.cleanup_uncertain", runId);
  },
});

/** Manual provider-account verification is recorded as an attestation, never an API observation. */
export const confirmAbsent = mutation({
  args: { ...scope, expectedCreationAt: v.number(), providerAbsenceReviewed: v.boolean() },
  handler: async (ctx, { teamId, runId, expectedCreationAt, providerAbsenceReviewed }): Promise<void> => {
    const { identity } = await requirePermission(ctx, teamId, "run:approve");
    const run = await scopedRun(ctx, teamId, runId);
    if (!providerAbsenceReviewed) throw new ConvexError("PROVIDER_REVIEW_REQUIRED");
    if (!run.leaseUntil || run.leaseUntil > Date.now()) throw new ConvexError("WORKER_ACTIVE");
    const session = run.browserSession;
    if (!session || session.state === "closed" || session.creationAt !== expectedCreationAt || (session.cleanupUntil && session.cleanupUntil > Date.now())) throw new ConvexError("INVALID_STATE");
    if (run.status === "running") await expireRun(ctx, run, identity.subject);
    await ctx.db.patch("runs", runId, { browserSession: { ...session, state: "closed", sessionId: undefined, closedAt: Date.now(), closureSource: "operator_review", cleanupUntil: undefined, cleanupBy: undefined, cleanupUncertain: false } });
    await audit(ctx, teamId, identity.subject, "session.absence_reviewed", runId);
  },
});
