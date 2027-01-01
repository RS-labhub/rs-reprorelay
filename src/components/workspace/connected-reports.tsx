"use client";

import { Component, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { ReportsSection, type ReportActionState } from "./reports-section";
import { ReportDetail } from "./report-detail";
import { ConnectedCapture } from "./connected-capture";
import { ConnectedCaptureHistory } from "./connected-capture-history";
import type { TeamTargets, VisibleMembership } from "./types";

class ReportsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <section className="workspace-message" role="alert"><h2>Report data unavailable</h2><p>Your current access or report data could not be confirmed. Previous reports and drafts are hidden.</p><a className="button button-secondary" href="/app">Reload workspace</a></section> : this.props.children; }
}

export function ConnectedReports({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  return <ReportsBoundary key={`${membership.team._id}:${membership.role}`}><ReportsData membership={membership} onNavigationLockChange={onNavigationLockChange} /></ReportsBoundary>;
}

function ReportsData({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  const teamId = membership.team._id;
  const reports = useQuery(api.reports.list, { teamId });
  const targets = useQuery(api.targets.list, { teamId });
  const createReport = useMutation(api.reports.create);
  return <ReportsSection membership={membership} reports={reports} targets={targets} onNavigationLockChange={onNavigationLockChange} createReport={(input) => createReport({ teamId, ...input })} renderReport={(reportId, action) => <ReportData key={reportId} membership={membership} targets={targets ?? []} reportId={reportId} action={action} />} />;
}

function ReportData({ membership, targets, reportId, action }: { membership: VisibleMembership; targets: TeamTargets; reportId: Id<"reports">; action: ReportActionState }) {
  const data = useQuery(api.reports.get, { reportId });
  const requestPlan = useMutation(api.runs.request);
  return <ReportDetail membership={membership} expectedReportId={reportId} targets={targets} data={data} action={action} requestPlan={(input) => requestPlan(input)} sessionHistory={<ConnectedCaptureHistory membership={membership} reportId={reportId} action={action} />} renderCapture={(onBack) => <ConnectedCapture teamId={membership.team._id} reportId={reportId} reportTitle={data?.report.title ?? "Saved report"} action={action} onBack={onBack} />} />;
}
