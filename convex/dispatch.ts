import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { audit, requirePermission } from "./lib/auth";
import { authorizedWorker } from "./lib/dispatch";
import { can } from "../src/lib/domain/permissions";
import { dispatchPolicySchema, executionStages } from "../src/lib/domain/dispatch";
import { CAPABILITY_TTL_MS, MIN_WORKER_LIFETIME_MS } from "../src/lib/domain/worker";

export const register = mutation({
  args: { teamId: v.id("teams"), maxRuns: v.number(), expiresAt: v.number() },
  handler: async (ctx, { teamId, maxRuns, expiresAt }) => {
    const { identity, membership } = await requirePermission(ctx, teamId, "run:execute");
    const now = Date.now();
    if (!dispatchPolicySchema.safeParse({ maxRuns }).success || !Number.isSafeInteger(expiresAt) || expiresAt - now < MIN_WORKER_LIFETIME_MS || expiresAt > now + CAPABILITY_TTL_MS) throw new ConvexError("INVALID_REQUEST");
    const recent = await ctx.db.query("workers").withIndex("by_team", q => q.eq("teamId", teamId).gt("_creationTime", now - CAPABILITY_TTL_MS)).take(20);
    if (recent.length >= 20) throw new ConvexError("RATE_LIMITED");
    const workerId = await ctx.db.insert("workers", { teamId, subject: identity.subject, membershipId: membership._id, maxRuns, claims: 0, expiresAt, lastSeenAt: now, state: "waiting" });
    await audit(ctx, teamId, identity.subject, "worker.registered", workerId);
    return workerId;
  },
});

export const heartbeat = mutation({
  args: { workerId: v.id("workers") },
  handler: async (ctx, { workerId }) => {
    const worker = await authorizedWorker(ctx, workerId);
    if (worker.state === "stopped" || worker.expiresAt <= Date.now()) throw new ConvexError("WORKER_UNAVAILABLE");
    await ctx.db.patch("workers", workerId, { lastSeenAt: Date.now() });
  },
});

export const stop = mutation({
  args: { workerId: v.id("workers") },
  handler: async (ctx, { workerId }) => {
    const worker = await authorizedWorker(ctx, workerId);
    if (worker.state === "stopped") return;
    await ctx.db.patch("workers", workerId, { state: "stopped" });
    await audit(ctx, worker.teamId, worker.subject, "worker.stopped", workerId);
  },
});

export const progress = mutation({
  args: { workerId: v.id("workers"), runId: v.id("runs"), stage: v.union(v.literal("validating"), v.literal("executing"), v.literal("cleanup"), v.literal("recording")) },
  handler: async (ctx, { workerId, runId, stage }) => {
    const worker = await authorizedWorker(ctx, workerId);
    const run = await ctx.db.get("runs", runId);
    const now = Date.now();
    if (!run || run.teamId !== worker.teamId || run.workerId !== workerId || worker.activeRunId !== runId || run.claimedBy !== worker.subject || run.status !== "running" || !run.leaseUntil || run.leaseUntil <= now || worker.expiresAt <= now || worker.state === "stopped") throw new ConvexError("INVALID_LEASE");
    if (!run.progress || executionStages.indexOf(stage) !== executionStages.indexOf(run.progress.stage) + 1) throw new ConvexError("INVALID_STATE");
    await ctx.db.patch("runs", runId, { progress: { stage, at: now } });
    await ctx.db.patch("workers", workerId, { lastSeenAt: now });
    await audit(ctx, worker.teamId, worker.subject, `run.${stage}`, runId);
  },
});

export const overview = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    const workers = await ctx.db.query("workers").withIndex("by_team", q => q.eq("teamId", teamId)).order("desc").take(21);
    const entries = await Promise.all(workers.slice(0, 20).map(async worker => {
      const member = await ctx.db.get("memberships", worker.membershipId);
      const authorized = member?.teamId === teamId && member.subject === worker.subject && !member.retainedForDeletion && can(member.role, "run:execute");
      const run = worker.activeRunId ? await ctx.db.get("runs", worker.activeRunId) : null;
      const related = run?.teamId === teamId && run.workerId === worker._id;
      return { workerId: worker._id, teamId, state: authorized ? worker.state : "unavailable" as const, maxRuns: worker.maxRuns, claims: worker.claims, expiresAt: worker.expiresAt, lastSeenAt: worker.lastSeenAt, activeRunId: related ? run._id : null, progress: related ? run.progress ?? null : null };
    }));
    const outcomes = (await Promise.all((["completed", "failed"] as const).map(status => ctx.db.query("runs").withIndex("by_team_status", q => q.eq("teamId", teamId).eq("status", status)).order("desc").take(6)))).flat();
    return { teamId, workers: entries, hasMoreWorkers: workers.length > 20, outcomes: outcomes.sort((a, b) => b._creationTime - a._creationTime).slice(0, 5).map(run => ({ runId: run._id, status: run.status, completedAt: run.completedAt ?? null, failureCode: run.failureCode ?? null })), hasMoreOutcomes: outcomes.length > 5 };
  },
});
