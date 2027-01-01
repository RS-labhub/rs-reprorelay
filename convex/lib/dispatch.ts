import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { requirePermission } from "./auth";
import { DISPATCH_STALE_MS } from "../../src/lib/domain/dispatch";
import { MIN_WORKER_LIFETIME_MS } from "../../src/lib/domain/worker";

export async function authorizedWorker(ctx: MutationCtx, workerId: Id<"workers">): Promise<Doc<"workers">> {
  const worker = await ctx.db.get("workers", workerId);
  if (!worker) throw new ConvexError("NOT_FOUND");
  const { identity, membership } = await requirePermission(ctx, worker.teamId, "run:execute");
  if (worker.subject !== identity.subject || worker.membershipId !== membership._id) throw new ConvexError("FORBIDDEN");
  return worker;
}

export async function claimWorker(ctx: MutationCtx, workerId: Id<"workers">, teamId: Id<"teams">): Promise<Doc<"workers">> {
  const worker = await authorizedWorker(ctx, workerId);
  if (worker.teamId !== teamId) throw new ConvexError("FORBIDDEN");
  const now = Date.now();
  if (worker.state === "stopped" || worker.claims >= worker.maxRuns || worker.expiresAt - now < MIN_WORKER_LIFETIME_MS || now - worker.lastSeenAt >= DISPATCH_STALE_MS) throw new ConvexError("WORKER_UNAVAILABLE");
  return worker;
}

export async function finishWorker(ctx: MutationCtx, run: Doc<"runs">, success: boolean): Promise<void> {
  if (!run.workerId) return;
  const worker = await ctx.db.get("workers", run.workerId);
  if (!worker || worker.teamId !== run.teamId || worker.activeRunId !== run._id) throw new ConvexError("INVALID_LEASE");
  await ctx.db.patch("workers", worker._id, { activeRunId: undefined, state: success && worker.state !== "stopped" && worker.claims < worker.maxRuns && worker.expiresAt - Date.now() >= MIN_WORKER_LIFETIME_MS ? "waiting" : "stopped", lastSeenAt: Date.now() });
}
