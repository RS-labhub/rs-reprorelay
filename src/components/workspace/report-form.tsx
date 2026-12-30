"use client";

import { useState, type FormEvent } from "react";
import { Dropdown } from "@/components/ui/dropdown";
import { reportDraftSchema } from "@/lib/domain/report-draft";
import type { Id } from "../../../convex/_generated/dataModel";
import type { TeamTargets } from "./types";
import type { useSettingsAction } from "./settings-feedback";

export type CreateReport = (input: { targetId: Id<"targets">; title: string; description: string }) => Promise<Id<"reports">>;

export function ReportForm({ targets, createReport, action, onSaved, onCancel }: {
  targets: TeamTargets; createReport: CreateReport; action: ReturnType<typeof useSettingsAction>; onSaved: (id: Id<"reports">) => void; onCancel: () => void;
}) {
  const [targetId, setTargetId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.disabled) return;
    const parsed = reportDraftSchema.safeParse({ targetId, title, description });
    const next: Record<string, string> = {};
    if (!parsed.success) for (const issue of parsed.error.issues) {
      const field = String(issue.path[0]);
      next[field] = field === "targetId" ? "Choose an enabled approved target explicitly." : field === "title" ? "Enter a report title using 1 to 160 characters." : "Describe the bug using 1 to 4000 characters.";
    }
    const target = targets.find((entry) => entry._id === targetId && entry.enabled);
    if (!target) next.targetId = "Choose a currently enabled approved target. Disabled targets cannot receive new reports.";
    setErrors(next);
    if (!parsed.success || !target || Object.keys(next).length) { document.getElementById(next.targetId ? "report-target" : next.title ? "report-title" : "report-description")?.focus(); return; }
    let reportId: Id<"reports"> | undefined;
    if (await action.perform(async () => { reportId = await createReport({ targetId: target._id, title: parsed.data.title, description: parsed.data.description }); }, "Report saved. Prepare a plan separately when ready.")) {
      if (reportId) onSaved(reportId);
    }
  }
  return <form className="report-form" aria-labelledby="new-report-heading" onSubmit={submit} noValidate aria-busy={action.pending}>
    <div className="section-heading"><h3 id="new-report-heading">New bug report</h3><p>Save the observed problem first, then prepare and review its reproduction plan. Do not include passwords, tokens, or customer data.</p></div>
    {Object.keys(errors).length > 1 && <p className="field-error" role="alert">Review the {Object.keys(errors).length} marked fields. No report was saved.</p>}
    <fieldset disabled={action.disabled}>
      <div className="field"><label htmlFor="report-target">Approved target</label><Dropdown id="report-target" value={targetId} onValueChange={(value) => { setTargetId(value); setErrors({}); }} placeholder="Choose an enabled target" disabled={action.disabled} options={targets.map((target) => ({ value: target._id, label: target.name, description: target.enabled ? "Enabled" : "Disabled", detail: target.origin, disabled: !target.enabled }))} aria-invalid={Boolean(errors.targetId)} aria-describedby={`report-target-hint${errors.targetId ? " report-target-error" : ""}`} /><p id="report-target-hint" className="supporting">Only applications already registered by this team. Saving a report does not contact the target.</p>{errors.targetId && <p className="field-error" role="alert" id="report-target-error">{errors.targetId}</p>}</div>
      <div className="field"><label htmlFor="report-title">Report title</label><input id="report-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} autoComplete="off" required aria-invalid={Boolean(errors.title)} aria-describedby={`report-title-hint${errors.title ? " report-title-error" : ""}`} /><p id="report-title-hint" className="supporting">A specific summary, 1 to 160 characters.</p>{errors.title && <p className="field-error" role="alert" id="report-title-error">{errors.title}</p>}</div>
      <div className="field"><label htmlFor="report-description">Bug description</label><textarea id="report-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={4000} rows={5} required aria-invalid={Boolean(errors.description)} aria-describedby={`report-description-hint${errors.description ? " report-description-error" : ""}`} /><p id="report-description-hint" className="supporting">Include what happened, what you expected, and useful context. Up to 4000 characters, stored as plain text.</p>{errors.description && <p className="field-error" role="alert" id="report-description-error">{errors.description}</p>}</div>
      <div className="form-actions"><button type="submit" className="button button-primary" disabled={action.disabled}>{action.pending ? "Saving report…" : "Save report"}</button><button type="button" className="button button-secondary" disabled={action.disabled} onClick={onCancel}>Discard draft</button></div>
    </fieldset>
  </form>;
}
