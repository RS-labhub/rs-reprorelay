"use client";

import { useState } from "react";
import type { FunctionArgs } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { ConfirmSettingsChange } from "./settings-feedback";
import type { ReportDetailData } from "./types";
import type { ReportActionState } from "./reports-section";

export type DeleteReport = (input: FunctionArgs<typeof api.reports.remove>) => Promise<Id<"reports">>;
type Props = { report: ReportDetailData["report"]; deletion: ReportDetailData["deletion"] | undefined; action: ReportActionState; deleteReport: DeleteReport; onDeleted: () => void };

export function ReportDeletion({ report, deletion, action, deleteReport, onDeleted }: Props) {
  const [confirming, setConfirming] = useState(false);
  const hasHistory = deletion?.hasRuns || deletion?.hasSessions;
  async function remove() {
    if (!confirming || action.disabled || !deletion || hasHistory) return;
    const saved = await action.perform(async () => {
      const removed = await deleteReport({ teamId: report.teamId, reportId: report._id, expected: { title: report.title, description: report.description, revision: report.revision ?? 0 }, reviewedDeletion: true });
      if (removed !== report._id) throw new Error("Report deletion was not confirmed");
    }, "Report deleted. Its audit history is retained.");
    if (saved) onDeleted();
    else setConfirming(false);
  }
  return <section className="report-subsection report-deletion" aria-labelledby="report-deletion-heading">
    <div><h3 id="report-deletion-heading">Delete report</h3><p className="supporting">{!deletion ? "Deletion availability could not be confirmed. Reload the workspace to check again." : hasHistory ? "This report has linked runs or saved sessions and cannot be deleted. You can still edit its title and description." : "Permanently remove this report. Only reports without runs or saved sessions can be deleted. Audit history is retained."}</p></div>
    <button type="button" className="button button-danger-outline" disabled={action.disabled || !deletion || hasHistory} onClick={() => setConfirming(true)}>Delete report</button>
    {confirming && !hasHistory && deletion && !action.problem?.blocked && <ConfirmSettingsChange title="Delete this report?" confirmLabel="Confirm report deletion" pending={action.pending} pendingLabel="Deleting report…" onConfirm={remove} onCancel={() => { if (!action.disabled) setConfirming(false); }}><p className="report-description">{report.title}</p><p>This permanently removes the report and its description. No runs or saved sessions are linked. Audit history is retained.</p><p>The report cannot be restored from this screen.</p></ConfirmSettingsChange>}
  </section>;
}
