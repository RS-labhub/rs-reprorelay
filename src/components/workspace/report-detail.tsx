"use client";

import { useState, type ReactNode } from "react";
import { can } from "@/lib/domain/permissions";
import { PlanEditor, type RequestPlan } from "./plan-editor";
import { PlanPreview } from "./plan-preview";
import type { ReportActionState } from "./reports-section";
import type { ReportDetailData, TeamTargets, VisibleMembership } from "./types";
import { useRecordNavigation } from "./record-navigation";
import type { Id } from "../../../convex/_generated/dataModel";
import { ReportContent, type UpdateReport } from "./report-content";
import { ReportDeletion, type DeleteReport } from "./report-deletion";

const statusLabels: Record<ReportDetailData["runs"][number]["status"], string> = { awaiting_approval: "Awaiting approval", queued: "Queued", running: "Running", completed: "Completed, not verification", failed: "Failed", cancelled: "Cancelled" };

type CaptureRenderer = (onBack: () => void) => ReactNode;
export function ReportDetail({ membership, data, expectedReportId, targets, requestPlan, action, renderCapture, sessionHistory, updateReport, deleteReport, onDeleted }: { membership: VisibleMembership; data: ReportDetailData | undefined; expectedReportId?: Id<"reports">; targets: TeamTargets; requestPlan: RequestPlan; action: ReportActionState; renderCapture?: CaptureRenderer; sessionHistory?: ReactNode; updateReport?: UpdateReport; deleteReport?: DeleteReport; onDeleted?: () => void }) {
  if (!data) return <p role="status" aria-busy="true">Loading the saved report and its plan requests…</p>;
  if (data.report.teamId !== membership.team._id || expectedReportId && data.report._id !== expectedReportId) return <p role="alert">This report is not available in the selected team. Return to the report list.</p>;
  return <SavedReport key={data.report._id + ":" + membership.role} membership={membership} data={data} targets={targets} requestPlan={requestPlan} action={action} renderCapture={renderCapture} sessionHistory={sessionHistory} updateReport={updateReport} deleteReport={deleteReport} onDeleted={onDeleted} />;
}

function SavedReport({ membership, data: { report, runs, deletion }, targets, requestPlan, action, renderCapture, sessionHistory, updateReport, deleteReport, onDeleted }: { membership: VisibleMembership; data: ReportDetailData; targets: TeamTargets; requestPlan: RequestPlan; action: ReportActionState; renderCapture?: CaptureRenderer; sessionHistory?: ReactNode; updateReport?: UpdateReport; deleteReport?: DeleteReport; onDeleted?: () => void }) {
  const navigation = useRecordNavigation();
  const [recording, setRecording] = useState(false);
  const target = targets.find((entry) => entry._id === report.targetId && entry.teamId === membership.team._id);
  const writer = can(membership.role, "report:write");
  const requests = runs.filter((run) => run.teamId === membership.team._id && run.reportId === report._id);
  if (recording && writer && target?.enabled && renderCapture) return renderCapture(() => { if (!action.disabled) { setRecording(false); requestAnimationFrame(() => document.getElementById("record-session-entry")?.focus()); } });
  return <div className="report-detail">
    <section aria-labelledby="saved-report-title" className="saved-report">
      <ReportContent key={JSON.stringify([report._id, report.revision ?? 0, report.title, report.description])} report={report} action={action} updateReport={writer ? updateReport : undefined} />
      <dl className="report-metadata"><div><dt>Target</dt><dd>{target?.name ?? "Unavailable"}{target && !target.enabled ? " (disabled)" : ""}</dd></div>{target && <div><dt>Origin</dt><dd><code className="wrap-identifier">{target.origin}</code></dd></div>}<div><dt>Reported</dt><dd><time dateTime={new Date(report._creationTime).toISOString()}>{new Date(report._creationTime).toLocaleString()}</time></dd></div></dl>
      <details className="report-identifier"><summary>Report identifier</summary><p className="supporting">Report ID: <code className="wrap-identifier">{report._id}</code></p></details>
    </section>
    <nav className="report-section-links" aria-label="Report sections">{writer && target?.enabled && <a href="#plan-editor-heading">Reproduction plan</a>}{sessionHistory && <a href="#session-history-heading">Saved sessions</a>}<a href="#stored-requests-heading">Run requests ({requests.length})</a></nav>
    {writer && target?.enabled && renderCapture && <div className="report-recording-entry"><div><h3>Capture steps from your app</h3><p className="supporting">Record supported clicks, then review the steps and add expected outcomes. You can also write a plan below.</p></div><button id="record-session-entry" type="button" className="button button-secondary" disabled={action.disabled} onClick={() => setRecording(true)}>Record session</button></div>}
    {writer && target?.enabled ? <PlanEditor report={report} origin={target.origin} requestPlan={requestPlan} action={action} /> : <p className="supporting settings-permission">{!writer ? "Your role can read saved plans but cannot request a new run." : "This report's target is unavailable or disabled. A new plan cannot be requested until an admin reviews the target. Local drafts and previews are discarded when target availability changes."}</p>}
    {sessionHistory}
    <section className="report-subsection report-requests" aria-labelledby="stored-requests-heading"><div className="section-heading"><h3 id="stored-requests-heading" tabIndex={-1}>Run requests</h3><p>Up to 50 recent requests for this report. Open a run for approval status, results and available evidence. A completed run does not verify a fix.</p></div>
      {!requests.length ? <div className="settings-empty"><p>No plan has been requested for this report.</p><p className="supporting">Prepare and preview a plan, then request a teammate&apos;s approval.</p></div> : <ul className="stored-plans" aria-label="Stored plan requests">{requests.map((run) => <li key={run._id} className="report-request"><div className="report-request-heading"><p>{statusLabels[run.status]}</p><p className="supporting">Requested <time dateTime={new Date(run._creationTime).toISOString()}>{new Date(run._creationTime).toLocaleString()}</time></p>{navigation && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => navigation.openRun(run._id)}>Open run</button>}</div><details><summary>Review stored plan</summary><p className="supporting">Run ID: <code className="wrap-identifier">{run._id}</code></p><PlanPreview plan={run.plan} />{run.recordVideo && <p className="supporting">Private replay video was requested. Open this run to check whether an actual clip is available to your current membership.</p>}</details></li>)}</ul>}
    </section>
    {writer && deleteReport && onDeleted && <ReportDeletion key={JSON.stringify([report._id, report.revision ?? 0, report.title, report.description])} report={report} deletion={deletion} action={action} deleteReport={deleteReport} onDeleted={onDeleted} />}
  </div>;
}
