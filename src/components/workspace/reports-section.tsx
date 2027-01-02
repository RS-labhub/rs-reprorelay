"use client";

import { useContext, useState, type ReactNode } from "react";
import { OpenTargetsContext } from "./target-navigation";
import { TextPanel } from "@/components/ui/text-panel";
import { can } from "@/lib/domain/permissions";
import type { Id } from "../../../convex/_generated/dataModel";
import { ReportForm, type CreateReport } from "./report-form";
import { SettingsFeedback, useSettingsAction } from "./settings-feedback";
import type { TeamReports, TeamTargets, VisibleMembership } from "./types";
import { useRecordNavigation } from "./record-navigation";

export type ReportActionState = ReturnType<typeof useSettingsAction>;
type DetailRenderer = (reportId: Id<"reports">, action: ReportActionState, onDeleted: () => void) => ReactNode;

export function ReportsSection({ membership, reports, targets, createReport, renderReport, onNavigationLockChange }: {
  membership: VisibleMembership; reports: TeamReports | undefined; targets: TeamTargets | undefined; createReport: CreateReport; renderReport: DetailRenderer; onNavigationLockChange: (locked: boolean) => void;
}) {
  const navigation = useRecordNavigation();
  const [localCreating, setLocalCreating] = useState(false);
  const [localSelected, setLocalSelected] = useState<Id<"reports">>();
  const creating = navigation ? navigation.newReport : localCreating;
  const selected = navigation ? navigation.reportId : localSelected;
  const setSelected = (id?: Id<"reports">) => navigation ? navigation.openReport(id) : setLocalSelected(id);
  const setCreating = (value: boolean) => navigation ? value ? navigation.openNewReport() : navigation.openReport() : setLocalCreating(value);
  const action = useSettingsAction(onNavigationLockChange, "Report records");
  const writer = can(membership.role, "report:write");
  const manager = can(membership.role, "target:manage");
  const openTargets = useContext(OpenTargetsContext);
  const ready = reports !== undefined && targets !== undefined;
  const enabled = targets?.some((target) => target.enabled);
  function back() { if (!action.disabled) { if (navigation) navigation.openReport(); else { setLocalSelected(undefined); setLocalCreating(false); } requestAnimationFrame(() => (document.getElementById("workspace-title") ?? document.getElementById("team-reports"))?.focus()); } }
  if (action.problem?.denied) return <SettingsFeedback action={action} />;
  return <TextPanel id="team-reports" title={selected ? "Report details" : "Bug reports"} className={selected ? "report-detail-panel" : ""} focusableHeading description={selected ? undefined : "Record a bug, prepare reproduction steps, and request independent approval."}>
    {!selected && <div className="settings-toolbar"><p className="supporting">{ready ? creating ? "Local report draft, not yet saved" : `${reports.length} recent ${reports.length === 1 ? "report" : "reports"} shown (up to 100)` : "Checking reports and approved targets…"}</p>
      {!creating && writer && ready && <button type="button" className="button button-primary" disabled={action.disabled || !enabled} onClick={() => { setCreating(true); requestAnimationFrame(() => document.getElementById("report-target")?.focus()); }}>New report</button>}
    </div>}
    {!writer && <p className="settings-permission supporting">Read-only access. Developers, admins, and owners can submit reports and request plans.</p>}
    {ready && !enabled && <div className="settings-empty">
      <p className="supporting">No enabled approved target is available. {manager ? "Register or enable an application your team has permission to test before submitting a report." : "Ask an admin or owner to register or enable an authorized application in Approved targets."}</p>
      {manager && openTargets && <div className="form-actions"><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { if (!action.disabled) openTargets(); }}>Open approved targets</button></div>}
    </div>}
    <SettingsFeedback action={action} />
    {!ready ? <p role="status" aria-busy="true">Loading reports and approved targets…</p> : selected ? <ReportSlot render={renderReport} reportId={selected} action={action} onDeleted={() => { setSelected(undefined); requestAnimationFrame(() => (document.getElementById("workspace-title") ?? document.getElementById("team-reports"))?.focus()); }} /> : creating && writer ? <ReportForm targets={targets} createReport={createReport} action={action} onCancel={back} onSaved={(id) => { if (!navigation) setLocalCreating(false); setSelected(id); }} /> : reports.length ? <ul className="settings-list" aria-label="Team reports">{reports.map((report) => {
      const target = targets.find((entry) => entry._id === report.targetId);
      return <li className="settings-row" key={report._id}><div className="settings-row-content"><h3>{report.title}</h3><p className="supporting">{target?.name ?? "Target unavailable"}{target && !target.enabled ? " · Disabled target" : ""}</p><p className="supporting">Reported <time dateTime={new Date(report._creationTime).toISOString()}>{new Date(report._creationTime).toLocaleString()}</time></p></div><button type="button" className="button button-secondary" disabled={action.disabled} aria-label={`Open report ${report.title}`} onClick={() => { if (!action.disabled) setSelected(report._id); }}>Open report</button></li>;
    })}</ul> : <div className="settings-empty"><h3>No bug reports yet</h3><p className="supporting">{writer ? "Start with an observed problem on an enabled approved target. Saving it does not request or execute a run." : "A developer can submit the team's first bug report against an enabled approved target."}</p></div>}
  </TextPanel>;
}

function ReportSlot({ render, reportId, action, onDeleted }: { render: DetailRenderer; reportId: Id<"reports">; action: ReportActionState; onDeleted: () => void }) { return render(reportId, action, onDeleted); }
