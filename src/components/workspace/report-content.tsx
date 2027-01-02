"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { FunctionArgs } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { reportDraftSchema } from "@/lib/domain/report-draft";
import type { ReportDetailData } from "./types";
import type { ReportActionState } from "./reports-section";

export type UpdateReport = (input: FunctionArgs<typeof api.reports.update>) => Promise<unknown>;
type Props = { report: ReportDetailData["report"]; action: ReportActionState; updateReport?: UpdateReport };

export function ReportContent({ report, action, updateReport }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => { heading.current?.focus(); }, []);
  function close() {
    setEditing(false);
    requestAnimationFrame(() => document.getElementById("edit-report-entry")?.focus());
  }
  if (editing && updateReport && !action.problem?.blocked) return <EditReport report={report} action={action} updateReport={updateReport} onClose={close} />;
  return <>
    <div className="report-summary-heading"><h3 id="saved-report-title" ref={heading} tabIndex={-1}>{report.title}</h3>{updateReport && <button id="edit-report-entry" type="button" className="button button-secondary" disabled={action.disabled} onClick={() => setEditing(true)}>Edit report</button>}</div>
    <p className="report-description">{report.description}</p>
  </>;
}

function EditReport({ report, action, updateReport, onClose }: Props & { updateReport: UpdateReport; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(report.title);
  const [description, setDescription] = useState(report.description);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { input.current?.focus(); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.disabled) return;
    const result = reportDraftSchema.safeParse({ targetId: report.targetId, title, description });
    if (!result.success) {
      const next: Record<string, string> = {};
      for (const issue of result.error.issues) next[String(issue.path[0])] = issue.path[0] === "title" ? "Enter a title using 1 to 160 characters." : "Describe the bug using 1 to 4000 characters.";
      setErrors(next);
      requestAnimationFrame(() => document.getElementById(next.title ? "edit-report-title" : "edit-report-description")?.focus());
      return;
    }
    setErrors({});
    if (await action.perform(() => updateReport({ teamId: report.teamId, reportId: report._id, expected: { title: report.title, description: report.description, revision: report.revision ?? 0 }, title: result.data.title, description: result.data.description }), "Report updated.")) onClose();
  }
  return <form className="report-form report-edit-form" aria-labelledby="saved-report-title" onSubmit={submit} noValidate aria-busy={action.pending}>
    <h3 id="saved-report-title">Edit report</h3>
    <fieldset disabled={action.disabled}>
      <div className="field"><label htmlFor="edit-report-title">Report title</label><input ref={input} id="edit-report-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={160} autoComplete="off" required aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? "edit-report-title-error" : undefined} />{errors.title && <p id="edit-report-title-error" role="alert" className="field-error">{errors.title}</p>}</div>
      <div className="field"><label htmlFor="edit-report-description">Bug description</label><textarea id="edit-report-description" value={description} onChange={event => setDescription(event.target.value)} maxLength={4000} rows={5} required aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? "edit-report-description-error" : undefined} />{errors.description && <p id="edit-report-description-error" role="alert" className="field-error">{errors.description}</p>}</div>
      <p className="supporting">These changes update the report text. Saved run plans and approvals stay unchanged.</p>
      <div className="form-actions"><button type="submit" className="button button-primary" disabled={action.disabled}>{action.pending ? "Saving changes…" : "Save changes"}</button><button type="button" className="button button-secondary" disabled={action.disabled} onClick={onClose}>Cancel editing</button></div>
    </fieldset>
  </form>;
}
