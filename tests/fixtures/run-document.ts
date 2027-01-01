import type { RunInspectionData } from "../../src/components/workspace/types";

/** Synthetic records only, never an application authority or terminal-state writer. */
export function observationDocument(view: RunInspectionData["run"], reportId = "synthetic_summary_report") {
  return {
    _id: view.runId, _creationTime: view.requestedAt, teamId: view.teamId, reportId, targetId: "synthetic_summary_target", status: view.status, plan: view.plan,
    requestedBy: view.requestedBy,
    ...(view.approvedBy === null ? {} : { approvedBy: view.approvedBy }), ...(view.approvedAt === null ? {} : { approvedAt: view.approvedAt }),
    ...(view.claimedBy === null ? {} : { claimedBy: view.claimedBy }), ...(view.leaseUntil === null ? {} : { leaseUntil: view.leaseUntil }),
    ...(view.completedAt === null ? {} : { completedAt: view.completedAt }),
    ...(view.status === "completed" ? { result: { assertions: view.observation.assertions } } : view.status === "failed" ? { failureCode: view.observation.kind } : {}),
  };
}
