import { inspectObservation } from "../../src/lib/domain/run-inspection";
import { observationSnapshot, observationRecordSnapshot } from "../../src/lib/domain/recorded-observation";
import { summarizeRecordedRun } from "../../src/lib/domain/workflow-contracts";

export function observationFixture(status: "completed" | "failed" = "completed", failureCode = "execution_failed", passed = false) {
  const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/navigation", actions: [
    { kind: "click" as const, selector: '[data-testid="open"]' },
    { kind: "assert_text" as const, selector: '[data-testid="panel"]', expected: "Open" },
    { kind: "click" as const, selector: '[data-testid="close"]' },
    { kind: "assert_text" as const, selector: '[data-testid="panel"]', expected: "Closed" },
  ] };
  const record = { _id: "syntheticrun", _creationTime: 1, teamId: "syntheticteam", reportId: "syntheticreport", targetId: "synthetictarget", status, plan,
    requestedBy: "synthetic_requester", approvedBy: "synthetic_admin", approvedAt: 2, claimedBy: "synthetic_worker", leaseUntil: 500, completedAt: 50,
    result: status === "completed" ? { assertions: [{ step: 1, passed }, { step: 3, passed: true }] } : undefined,
    failureCode: status === "failed" ? failureCode : undefined,
  };
  const view = { runId: record._id, teamId: record.teamId, status, requestedAt: 1, requestedBy: record.requestedBy, approvedBy: record.approvedBy, approvedAt: 2, claimedBy: record.claimedBy, leaseUntil: 500, completedAt: 50,
    report: { title: "Synthetic navigation issue", description: "Inert report text" }, target: { name: "Synthetic target", origin: plan.origin, enabled: true }, plan, observation: inspectObservation(record),
  };
  const member = { _id: "syntheticmember", _creationTime: 1, teamId: record.teamId, subject: "synthetic_viewer", role: "viewer" as const };
  return { record, view, member };
}

export function observationReply(source = observationFixture()) {
  const { record, view, member } = source;
  const input = record.status === "completed" ? { version: 1, status: record.status, plan: record.plan, result: record.result } : { version: 1, status: record.status, plan: record.plan, failureCode: record.failureCode };
  return { state: "ready" as const, teamId: record.teamId, runId: record._id, membershipId: member._id, source: observationSnapshot(view), recordSource: observationRecordSnapshot(record), summary: summarizeRecordedRun(input) };
}
