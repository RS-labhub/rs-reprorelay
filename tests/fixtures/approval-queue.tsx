// Synthetic queue state only. No application route imports this adapter.
import { useState } from "react";
import { ConvexError } from "convex/values";
import { ApprovalQueue, ApprovalQueueUnavailable } from "../../src/components/workspace/approval-queue";
import type { ApprovalQueueEntry, VisibleMembership } from "../../src/components/workspace/types";
import type { Id } from "../../convex/_generated/dataModel";
import { can } from "../../src/lib/domain/permissions";

export function SyntheticQueue({ membership, scenario, targetEnabled, runPresent, revision, onNavigationLockChange, write }: {
  membership: VisibleMembership; scenario: string; targetEnabled: boolean; runPresent: boolean; revision: number; onNavigationLockChange: (locked: boolean) => void; write: (decision: "approve" | "cancel", runId: string) => Promise<void>;
}) {
  const manager = can(membership.role, "run:approve");
  const time = Date.UTC(2026, 11, 29, 12);
  const [runs, setRuns] = useState<ApprovalQueueEntry[]>(scenario === "queue-empty" ? [] : [
    { runId: "synthetic_approval_run_1" as Id<"runs">, teamId: membership.team._id, status: "awaiting_approval", requestedAt: time, requestedBy: scenario === "queue-self" ? "user_owner" : "user_requester", requestedByCurrentUser: scenario === "queue-self", approvedBy: null, approvedAt: null, report: { title: "Synthetic discount approval", description: "Observed: two discounts. Expected: apply one discount." }, target: { name: "Synthetic checkout", origin: "https://fixture.reprorelay.dev", enabled: true }, plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/checkout", actions: [{ kind: "click", selector: '[data-testid="discount"]' }, { kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] }, canApprove: true, canCancel: true, approvalBlock: null },
    { runId: "synthetic_queued_run_2" as Id<"runs">, teamId: membership.team._id, status: "queued", requestedAt: time + 1000, requestedBy: "user_requester", requestedByCurrentUser: false, approvedBy: "user_independentAdmin", approvedAt: time + 2000, report: { title: "Already approved synthetic report", description: "This saved run is queued, not executed or verified." }, target: { name: "Synthetic checkout", origin: "https://fixture.reprorelay.dev", enabled: true }, plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/checkout", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] }, canApprove: false, canCancel: true, approvalBlock: "already_approved" },
  ]);
  const entries = runs.filter((entry) => runPresent || entry.runId !== "synthetic_approval_run_1").map((entry): ApprovalQueueEntry => {
    const target = entry.target ? { ...entry.target, enabled: targetEnabled && scenario !== "queue-disabled" } : null;
    const invalid = scenario === "queue-invalid";
    const plan = invalid ? null : entry.plan ? { ...entry.plan, actions: entry.plan.actions.map((step) => step.kind === "assert_text" ? { ...step, expected: `$${78 + revision}` } : step) } : null;
    const approvalBlock = invalid ? "invalid_context" : !manager ? "role" : entry.status === "queued" ? "already_approved" : entry.requestedByCurrentUser ? "self" : !target?.enabled ? "target_disabled" : null;
    return { ...entry, ...(scenario === "queue-video" ? { recordVideo: true as const } : {}), teamId: scenario === "queue-wrong-team" ? "synthetic_foreign_team" as Id<"teams"> : entry.teamId, report: invalid ? null : entry.report, target: invalid ? null : target, plan, canApprove: approvalBlock === null, canCancel: manager, approvalBlock };
  });
  if (scenario === "queue-unavailable") return <ApprovalQueueUnavailable />;
  async function decide(decision: "approve" | "cancel", runId: ApprovalQueueEntry["runId"]) {
    await write(decision, runId);
    if (scenario === `queue-${decision}-failed`) throw new Error("synthetic raw provider payload must never appear");
    if (scenario === `queue-${decision}-denied`) throw new ConvexError("FORBIDDEN");
    if (scenario === `queue-${decision}-stale`) throw new ConvexError("INVALID_STATE");
    if (scenario === "queue-approve-disabled-error") throw new ConvexError("TARGET_DISABLED");
    if (scenario === "queue-approve-self-error") throw new ConvexError("INDEPENDENT_APPROVAL_REQUIRED");
    if (decision === "cancel") setRuns((current) => current.filter((entry) => entry.runId !== runId));
    else setRuns((current) => current.map((entry) => entry.runId === runId ? { ...entry, status: "queued", approvedBy: "user_owner", approvedAt: time + 3000 } : entry));
  }
  return <ApprovalQueue membership={membership} data={scenario === "queue-loading" ? undefined : { canManage: manager, awaiting: entries.filter((entry) => entry.status === "awaiting_approval"), queued: entries.filter((entry) => entry.status === "queued"), hasMoreAwaiting: scenario === "queue-truncated", hasMoreQueued: scenario === "queue-truncated" }} onNavigationLockChange={onNavigationLockChange} actions={{ approve: (runId) => decide("approve", runId), cancel: (runId) => decide("cancel", runId) }} />;
}
