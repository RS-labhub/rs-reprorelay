import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { can } from "../../src/lib/domain/permissions";
import { buildPlan, type ReproductionPlan } from "../../src/lib/domain/plan";

export function captureVisible(record: Doc<"captures">, membership: Doc<"memberships">): boolean {
  return record.state === "shared" || record.state === "deleted" && record.sharedAt !== undefined || can(membership.role, "evidence:review") || record.uploaderMembershipId === membership._id && can(membership.role, "report:write");
}

export function capturePlan(record: Doc<"captures">, origin: string): ReproductionPlan {
  if (record.state === "deleted" || !record.plan) throw new ConvexError("CAPTURE_UNAVAILABLE");
  try {
    const plan = buildPlan(record.plan);
    if (plan.origin !== origin) throw new Error();
    return plan;
  } catch { throw new ConvexError("CAPTURE_UNAVAILABLE"); }
}

export function liveCapturePlan(record: Doc<"captures">, origin: string): ReproductionPlan {
  const plan = capturePlan(record, origin);
  if (!Number.isSafeInteger(record.expiresAt) || record.expiresAt <= Date.now()) throw new ConvexError("CAPTURE_EXPIRED");
  return plan;
}

export function sameCapturePlan(left: ReproductionPlan, right: ReproductionPlan): boolean {
  return left.version === right.version && left.origin === right.origin && left.path === right.path && left.actions.length === right.actions.length && left.actions.every((action, index) => {
    const other = right.actions[index];
    return action.kind === other.kind && action.selector === other.selector && (action.kind !== "assert_text" || other.kind === "assert_text" && action.expected === other.expected);
  });
}
