// Synthetic browser-test state only. Never imported by application routes.
import { useState } from "react";
import { ConvexError } from "convex/values";
import { ReportsSection } from "../../src/components/workspace/reports-section";
import { ReportDetail } from "../../src/components/workspace/report-detail";
import { CaptureHistory } from "../../src/components/workspace/capture-history";
import { CaptureScreen } from "../../src/components/workspace/capture-screen";
import type { Id } from "../../convex/_generated/dataModel";
import type { ReportDetailData, TeamReports, TeamTargets, VisibleMembership } from "../../src/components/workspace/types";

export function SyntheticReports({ membership, scenario, targetEnabled, onNavigationLockChange, write }: { membership: VisibleMembership; scenario: string; targetEnabled: boolean; onNavigationLockChange: (locked: boolean) => void; write: (kind: "report" | "plan", payload: unknown) => Promise<void> }) {
  const teamId = membership.team._id;
  const targetId = "synthetic_report_target" as Id<"targets">;
  const reportId = "synthetic_report_1" as Id<"reports">;
  const time = Date.UTC(2026, 11, 29, 12);
  const [reports, setReports] = useState<TeamReports>(scenario === "reports-empty" ? [] : [{ _id: reportId, _creationTime: time, teamId, targetId, createdBy: "user_developer", title: "Synthetic discount bug", description: "Observed: two discounts.\nExpected: apply one discount to the total." }]);
  const [runs, setRuns] = useState<ReportDetailData["runs"]>(scenario === "reports-viewer" || scenario === "reports-stored" ? [{ _id: "synthetic_stored_run" as Id<"runs">, _creationTime: time, teamId, reportId, targetId, requestedBy: "user_developer", status: "awaiting_approval", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/checkout", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] } }] : []);
  const [linkedSession, setLinkedSession] = useState(scenario === "reports-session-linked");
  const [managementWrites, setManagementWrites] = useState(0);
  const [lastManagement, setLastManagement] = useState("");
  const targets: TeamTargets = scenario === "reports-no-targets" ? [] : [{ _id: targetId, _creationTime: time, teamId, name: "Synthetic checkout", origin: "https://fixture.reprorelay.dev", enabled: targetEnabled && scenario !== "reports-disabled", createdBy: "user_owner" }, { _id: "synthetic_disabled_target" as Id<"targets">, _creationTime: time, teamId, name: "Disabled synthetic target", origin: "https://disabled.reprorelay.dev", enabled: false, createdBy: "user_owner" }];
  async function mutate(kind: "report" | "plan", payload: unknown) {
    await write(kind, payload);
    if (scenario === `reports-${kind === "report" ? "create" : "plan"}-failed`) throw new Error("synthetic raw provider payload must never appear");
    if (scenario === `reports-${kind === "report" ? "create" : "plan"}-denied`) throw new ConvexError("FORBIDDEN");
    if (scenario === "reports-target-race") throw new ConvexError(kind === "report" ? "INVALID_TARGET" : "TARGET_DISABLED");
    if (scenario === "reports-opaque-error") throw new ConvexError("toString");
  }
  async function unavailable(): Promise<never> { throw new Error("Capture writes are outside this synthetic report fixture."); }
  async function manage(kind: "edit" | "delete", input: unknown) {
    setManagementWrites(count => count + 1);
    setLastManagement(JSON.stringify(input));
    if (scenario === `reports-${kind}-pending`) await new Promise<void>(resolve => window.addEventListener("synthetic-resolve-report-management", () => resolve(), { once: true }));
    if (scenario === `reports-${kind}-denied`) throw new ConvexError("FORBIDDEN");
    if (scenario === `reports-${kind}-failed`) throw new Error("synthetic raw provider payload must stay hidden");
    if (scenario === `reports-${kind}-stale`) throw new ConvexError("REPORT_CHANGED");
    if (kind === "delete" && scenario === "reports-delete-race") throw new ConvexError("REPORT_HAS_HISTORY");
  }
  return <><ReportsSection membership={membership} targets={scenario === "reports-loading" ? undefined : targets} reports={scenario === "reports-loading" ? undefined : reports} onNavigationLockChange={onNavigationLockChange} createReport={async (input) => {
    await mutate("report", input);
    const id = `synthetic_report_${reports.length + 1}` as Id<"reports">;
    setReports((current) => [{ _id: id, _creationTime: time + 1000, teamId, createdBy: "user_developer", ...input }, ...current]);
    return id;
  }} renderReport={(id, action, onDeleted) => {
    const report = reports.find((entry) => entry._id === id);
    const data = report && scenario !== "reports-detail-loading" ? { report: scenario === "reports-wrong-team" ? { ...report, teamId: "synthetic_other_team" as Id<"teams"> } : report, runs: runs.filter((run) => run.reportId === id), deletion: { hasRuns: runs.some(run => run.reportId === id), hasSessions: linkedSession } } : undefined;
    return <ReportDetail membership={membership} data={data} targets={targets} action={action}
      onDeleted={onDeleted}
      updateReport={async input => { await manage("edit", input); setReports(current => current.map(entry => entry._id === input.reportId ? { ...entry, title: input.title, description: input.description, revision: (entry.revision ?? 0) + 1 } : entry)); }}
      deleteReport={async input => { await manage("delete", input); setReports(current => current.filter(entry => entry._id !== input.reportId)); return input.reportId; }}
      sessionHistory={<CaptureHistory membership={membership} reportId={id} action={action} state={{ kind: "ready", data: { teamId, reportId: id, entries: [], hasMore: false, omittedEntries: false } }} actions={{ read: unavailable, share: unavailable, remove: unavailable, request: unavailable }} />}
      renderCapture={onBack => <CaptureScreen teamId={teamId} reportId={id} reportTitle={report?.title ?? "Synthetic report"} action={action} onBack={onBack} context={{ teamId, reportId: id, targetId, origin: "https://fixture.reprorelay.dev", canCapture: true, canConfigure: false, receipts: [] }} save={unavailable} configure={unavailable} remove={unavailable} />}
      requestPlan={async (input) => {
      await mutate("plan", input);
      const id = `synthetic_requested_run_${runs.length + 1}` as Id<"runs">;
      setRuns((current) => [{ _id: id, _creationTime: time + 2000, teamId, reportId: input.reportId, targetId, requestedBy: "user_developer", status: "awaiting_approval", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: input.path, actions: input.actions } }, ...current]);
      return id;
    }} />;
  }} /><aside aria-label="Synthetic report management controls"><output aria-label="Report management writes">{managementWrites}</output><output aria-label="Last report management payload">{lastManagement}</output><button type="button" onClick={() => window.dispatchEvent(new Event("synthetic-resolve-report-management"))}>Resolve report management write</button><button type="button" onClick={() => setReports(current => current.map(report => ({ ...report, title: "Changed by another teammate", revision: (report.revision ?? 0) + 1 })))}>Change report externally</button><button type="button" onClick={() => setLinkedSession(true)}>Link a saved session externally</button></aside></>;
}
