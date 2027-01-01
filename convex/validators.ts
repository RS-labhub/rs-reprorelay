import { v } from "convex/values";

export const role = v.union(v.literal("owner"), v.literal("admin"), v.literal("developer"), v.literal("viewer"));
export const action = v.union(
  v.object({ kind: v.literal("click"), selector: v.string() }),
  v.object({ kind: v.literal("assert_text"), selector: v.string(), expected: v.string() }),
);
export const plan = v.object({ version: v.literal(1), origin: v.string(), path: v.string(), actions: v.array(action) });
export const runStatus = v.union(v.literal("awaiting_approval"), v.literal("queued"), v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled"));
export const runResult = v.object({ assertions: v.array(v.object({ step: v.number(), passed: v.boolean() })) });
export const verificationSource = v.object({
  reportId: v.id("reports"), targetId: v.id("targets"), reportTitle: v.string(), reportDescription: v.string(),
  targetName: v.string(), targetOrigin: v.string(), targetEnabled: v.boolean(),
  requestedBy: v.string(), approvedBy: v.string(), approvedAt: v.number(), claimedBy: v.string(), leaseUntil: v.number(), completedAt: v.number(),
  plan, result: runResult,
});
export const failureCode = v.union(v.literal("execution_failed"), v.literal("cleanup_failed"), v.literal("lease_expired"));
export const issueKind = v.union(v.literal("assertion_mismatch"), failureCode);
