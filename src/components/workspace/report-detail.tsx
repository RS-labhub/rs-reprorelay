"use client";

import { useEffect, useRef } from "react";
import { can } from "@/lib/domain/permissions";
import { PlanEditor, type RequestPlan } from "./plan-editor";
import { PlanPreview } from "./plan-preview";
import type { ReportActionState } from "./reports-section";
import type { ReportDetailData, TeamTargets, VisibleMembership } from "./types";
import { useRecordNavigation } from "./record-navigation";
import type { Id } from "../../../convex/_generated/dataModel";

const statusLabels: Record<ReportDetailData["runs"][number]["status"], string> = { awaiting_approval: "Awaiting approval", queued: "Queued", running: "Running", completed: "Completed, not verification", failed: "Failed", cancelled: "Cancelled" };

export function ReportDetail({ membership, data, expectedReportId, targets, requestPlan, action }: { membership: VisibleMembership; data: ReportDetailData | undefined; expectedReportId?: Id<"reports">; targets: TeamTargets; requestPlan: RequestPlan; action: ReportActionState }) {
  if (!data) return <p role="status" aria-busy="true">Loading the saved report and its plan requests…</p>;
  if (data.report.teamId !== membership.team._id || expectedReportId && data.report._id !== expectedReportId) return <p role="alert">This report is not available in the selected team. Return to the report list.</p>;
  return <SavedReport key={data.report._id} membership={membership} data={data} targets={targets} requestPlan={requestPlan} action={action} />;
}

function SavedReport({ membership, data: { report, runs }, targets, requestPlan, action }: { membership: VisibleMembership; data: ReportDetailData; targets: TeamTargets; requestPlan: RequestPlan; action: ReportActionState }) {
  const navigation = useRecordNavigation();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  const target = targets.find((entry) => entry._id === report.targetId && entry.teamId === membership.team._id);
  const writer = can(membership.role, "report:write");
  const requests = runs.filter((run) => run.teamId === membership.team._id && run.reportId === report._id);
  return <>
    <section aria-labelledby="saved-report-title" className="saved-report"><h3 id="saved-report-title" ref={title} tabIndex={-1}>{report.title}</h3><p className="supporting">Target: {target?.name ?? "Unavailable"}{target ? ` · ${target.enabled ? "Enabled" : "Disabled"}` : ""}</p><p className="report-description">{report.description}</p><details><summary>Report identifier</summary><p className="supporting">Report ID: <code className="wrap-identifier">{report._id}</code></p></details></section>
    {writer && target?.enabled ? <PlanEditor report={report} origin={target.origin} requestPlan={requestPlan} action={action} /> : <p className="supporting settings-permission">{!writer ? "Your role can read saved plans but cannot request a new run." : "This report's target is unavailable or disabled. A new plan cannot be requested until an admin reviews the target. Local drafts and previews are discarded when target availability changes."}</p>}
    <section className="report-subsection" aria-labelledby="stored-requests-heading"><div className="section-heading"><h3 id="stored-requests-heading">Stored plan requests</h3><p>Up to 50 recent requests for this report. These snapshots cannot be edited here. Lifecycle status is not a claim of successful assertions or a verified fix.</p></div>
      {!requests.length ? <p className="supporting">No plan has been requested for this report.</p> : <ul className="stored-plans" aria-label="Stored plan requests">{requests.map((run) => <li key={run._id}><details><summary><span>{statusLabels[run.status]}</span><span className="supporting"><time dateTime={new Date(run._creationTime).toISOString()}>{new Date(run._creationTime).toLocaleString()}</time></span><span className="supporting">Review stored plan</span></summary><p className="supporting">Run ID: <code className="wrap-identifier">{run._id}</code></p><PlanPreview plan={run.plan} /></details>{navigation && <div className="form-actions"><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => navigation.openRun(run._id)}>Open run</button></div>}</li>)}</ul>}
    </section>
  </>;
}
