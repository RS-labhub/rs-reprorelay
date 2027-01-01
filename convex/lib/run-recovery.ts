import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { audit } from "./auth";
import { notifyRunIssue } from "./notifications";
import { finishWorker } from "./dispatch";

export async function expireRun(ctx: MutationCtx, run: Doc<"runs">, actor: string): Promise<void> {
  const completedAt = Date.now();
  if (run.status !== "running" || !run.leaseUntil || run.leaseUntil > completedAt) throw new ConvexError("LEASE_NOT_EXPIRED");
  await ctx.db.patch("runs", run._id, { status: "failed", failureCode: "lease_expired", completedAt });
  await finishWorker(ctx, run, false);
  await audit(ctx, run.teamId, actor, "run.expired", run._id);
  await notifyRunIssue(ctx, { ...run, status: "failed", failureCode: "lease_expired", completedAt });
}
