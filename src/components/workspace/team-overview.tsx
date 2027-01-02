"use client";

import { Icon } from "@/components/ui/icon";
import { TextPanel } from "@/components/ui/text-panel";
import { can } from "@/lib/domain/permissions";
import type { Id } from "../../../convex/_generated/dataModel";
import type { ReadState, RunHistoryData, SpendingData, TeamReports, TeamTargets, VisibleMembership } from "./types";
import { NeedsAttention } from "./run-history";
import { ExpensesSummary } from "./billing";

export type TeamOverviewProps = {
  membership: VisibleMembership;
  onOpenReports: (reportId?: Id<"reports">, create?: boolean) => void;
  onOpenTargets: () => void;
  onOpenRuns: (runId?: Id<"runs">) => void;
  onOpenBilling?: () => void;
  spending?: ReadState<SpendingData>;
  attention?: ReadState<RunHistoryData>;
  locked?: boolean;
  reports?: TeamReports;
  targets?: TeamTargets;
  error?: boolean;
};

function ReportedTime({ value }: { value: number }) {
  if (!Number.isFinite(value) || value < 0 || value > 8_640_000_000_000_000) return <>Date unavailable</>;
  const date = new Date(value);
  return <time dateTime={date.toISOString()}>{date.toLocaleString()}</time>;
}

export function TeamOverview({ membership, reports, targets, attention = { kind: "loading" }, spending = { kind: "loading" }, error = false, locked = false, onOpenReports, onOpenTargets, onOpenRuns, onOpenBilling }: TeamOverviewProps) {
  const teamId = membership.team._id;
  const invalid = reports?.some(report => report.teamId !== teamId) || targets?.some(target => target.teamId !== teamId);
  if (error || invalid) return <TextPanel id="overview-activity-heading" title="Team activity unavailable">
    <div role="alert" className="settings-empty"><p>We couldn’t confirm your access or load this team’s reports and targets. Previous activity is hidden.</p><p className="supporting">Check your connection and sign-in, then reload the workspace.</p><div><a className="button button-secondary" href="/app">Reload workspace</a></div></div>
  </TextPanel>;
  if (reports === undefined || targets === undefined) return <TextPanel id="overview-activity-heading" title="Your next step">
    <p role="status" aria-busy="true" className="supporting">Loading this team’s reports and approved targets…</p>
  </TextPanel>;

  const writer = can(membership.role, "report:write");
  const manager = can(membership.role, "target:manage");
  const enabled = targets.some(target => target.enabled);
  const recent = [...reports].sort((a, b) => b._creationTime - a._creationTime).slice(0, 5);
  const title = !writer ? "Explore your team’s work" : enabled ? "Report a bug" : manager ? "Set up an app to test" : "Ask for an approved target";
  const description = !writer ? "Read bug reports and inspect recorded run results. Your viewer role keeps this workspace read-only." : enabled ? "Describe what happened and what you expected. After saving, prepare a plan for a different admin or owner to review." : manager ? "Register or enable an application your team owns or has permission to test before submitting a report." : "Ask an admin or owner to register or enable an application in Approved targets. You can read existing reports and run results while you wait.";

  return <div className="overview-activity">
    <TextPanel id="overview-next-heading" title={title} description={description} className="overview-next">
      <div className="form-actions">
        {writer && enabled ? <button type="button" className="button button-primary" disabled={locked} onClick={() => { if (!locked) onOpenReports(undefined, true); }}><Icon name="plus" />New report</button> : writer && manager ? <button type="button" className="button button-primary" disabled={locked} onClick={() => { if (!locked) onOpenTargets(); }}>Set up approved target<Icon name="arrow" /></button> : null}
        <button type="button" className={`button ${!writer || !enabled && !manager ? "button-primary" : "button-secondary"}`} disabled={locked} onClick={() => { if (!locked) onOpenReports(); }}>View reports</button>
        <button type="button" className="button button-secondary" disabled={locked} onClick={() => { if (!locked) onOpenRuns(); }}>View run results</button>
      </div>
    </TextPanel>
    <ExpensesSummary teamId={teamId} spending={spending} onOpenBilling={onOpenBilling} locked={locked} />
    <div className="overview-activity-grid">
    <NeedsAttention membership={membership} history={attention} onSelect={onOpenRuns} disabled={locked} />
    <TextPanel id="overview-reports-heading" title="Recent reports" description="Open a saved bug report to read its reproduction plans and follow its runs.">
      {recent.length ? <>
        <p className="supporting">Showing {recent.length} recent {recent.length === 1 ? "report" : "reports"}, newest first. Up to five appear here; Reports lists up to 100.</p>
        <ul className="settings-list" aria-label="Recent team reports">{recent.map(report => {
          const target = targets.find(entry => entry._id === report.targetId);
          return <li className="settings-row" key={report._id}><div className="settings-row-content"><h3>{report.title}</h3><p className="supporting">{target?.name ?? "Target unavailable"}{target && !target.enabled ? " · Disabled target" : ""}</p><p className="supporting">Reported <ReportedTime value={report._creationTime} /></p></div><button type="button" className="button button-secondary" disabled={locked} aria-label={`Open report ${report.title}`} onClick={() => { if (!locked) onOpenReports(report._id); }}>Open report<Icon name="arrow" /></button></li>;
        })}</ul>
      </> : <div className="settings-empty"><Icon name="report" /><h3>No bug reports yet</h3><p className="supporting">{!writer ? "Reports and their run results will appear here after a developer submits a bug. You can browse the team’s reports and runs with your viewer role." : enabled ? "Use New report to describe an observed problem on an approved target. Saving a report does not start a run." : "The team’s bug reports will appear here. An enabled approved target is needed before a developer can submit the first report."}</p></div>}
    </TextPanel>
    </div>
  </div>;
}
