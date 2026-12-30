// Synthetic browser-test state only. Never imported by application routes.
import { useState } from "react";
import { ConvexError } from "convex/values";
import { ReportsSection } from "../../src/components/workspace/reports-section";
import { ReportDetail } from "../../src/components/workspace/report-detail";
import type { Id } from "../../convex/_generated/dataModel";
import type { ReportDetailData, TeamReports, TeamTargets, VisibleMembership } from "../../src/components/workspace/types";

export function SyntheticReports({ membership, scenario, targetEnabled, onNavigationLockChange, write }: { membership: VisibleMembership; scenario: string; targetEnabled: boolean; onNavigationLockChange: (locked: boolean) => void; write: (kind: "report" | "plan", payload: unknown) => Promise<void> }) {
  const teamId = membership.team._id;
  const targetId = "synthetic_report_target" as Id<"targets">;
  const reportId = "synthetic_report_1" as Id<"reports">;
  const time = Date.UTC(2026, 11, 29, 12);
  const [reports, setReports] = useState<TeamReports>(scenario === "reports-empty" ? [] : [{ _id: reportId, _creationTime: time, teamId, targetId, createdBy: "user_developer", title: "Synthetic discount bug", description: "Observed: two discounts.\nExpected: apply one discount to the total." }]);
  const [runs, setRuns] = useState<ReportDetailData["runs"]>(scenario === "reports-viewer" || scenario === "reports-stored" ? [{ _id: "synthetic_stored_run" as Id<"runs">, _creationTime: time, teamId, reportId, targetId, requestedBy: "user_developer", status: "awaiting_approval", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/checkout", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] } }] : []);
  const targets: TeamTargets = scenario === "reports-no-targets" ? [] : [{ _id: targetId, _creationTime: time, teamId, name: "Synthetic checkout", origin: "https://fixture.reprorelay.dev", enabled: targetEnabled && scenario !== "reports-disabled", createdBy: "user_owner" }, { _id: "synthetic_disabled_target" as Id<"targets">, _creationTime: time, teamId, name: "Disabled synthetic target", origin: "https://disabled.reprorelay.dev", enabled: false, createdBy: "user_owner" }];
  async function mutate(kind: "report" | "plan", payload: unknown) {
    await write(kind, payload);
    if (scenario === `reports-${kind === "report" ? "create" : "plan"}-failed`) throw new Error("synthetic raw provider payload must never appear");
    if (scenario === `reports-${kind === "report" ? "create" : "plan"}-denied`) throw new ConvexError("FORBIDDEN");
    if (scenario === "reports-target-race") throw new ConvexError(kind === "report" ? "INVALID_TARGET" : "TARGET_DISABLED");
    if (scenario === "reports-opaque-error") throw new ConvexError("toString");
  }
  return <ReportsSection membership={membership} targets={scenario === "reports-loading" ? undefined : targets} reports={scenario === "reports-loading" ? undefined : reports} onNavigationLockChange={onNavigationLockChange} createReport={async (input) => {
    await mutate("report", input);
    const id = `synthetic_report_${reports.length + 1}` as Id<"reports">;
    setReports((current) => [{ _id: id, _creationTime: time + 1000, teamId, createdBy: "user_developer", ...input }, ...current]);
    return id;
  }} renderReport={(id, action) => {
    const report = reports.find((entry) => entry._id === id);
    const data = report && scenario !== "reports-detail-loading" ? { report: scenario === "reports-wrong-team" ? { ...report, teamId: "synthetic_other_team" as Id<"teams"> } : report, runs: runs.filter((run) => run.reportId === id) } : undefined;
    return <ReportDetail membership={membership} data={data} targets={targets} action={action} requestPlan={async (input) => {
      await mutate("plan", input);
      const id = `synthetic_requested_run_${runs.length + 1}` as Id<"runs">;
      setRuns((current) => [{ _id: id, _creationTime: time + 2000, teamId, reportId: input.reportId, targetId, requestedBy: "user_developer", status: "awaiting_approval", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: input.path, actions: input.actions } }, ...current]);
      return id;
    }} />;
  }} />;
}
