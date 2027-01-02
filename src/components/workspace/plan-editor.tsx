"use client";

import { useRef, useState, type FormEvent } from "react";
import { Dropdown } from "@/components/ui/dropdown";
import { validatePlanDraft, type PlanDraft, type PlanDraftAction, type PlanDraftErrors } from "@/lib/domain/plan-draft";
import type { ReproductionPlan } from "@/lib/domain/plan";
import type { Id } from "../../../convex/_generated/dataModel";
import { PlanPreview } from "./plan-preview";
import type { ReportDetailData } from "./types";
import type { useSettingsAction } from "./settings-feedback";
import { useRecordNavigation } from "./record-navigation";

type ActionState = ReturnType<typeof useSettingsAction>;
export type RequestPlan = (input: { reportId: Id<"reports">; path: string; actions: ReproductionPlan["actions"]; recordVideo?: true; videoSafeTarget?: true }) => Promise<Id<"runs">>;
const initialDraft = (): PlanDraft => ({ path: "/", actions: [{ id: "step-1", kind: "assert_text", testId: "", expected: "" }] });

export function PlanEditor({ report, origin, requestPlan, action }: { report: ReportDetailData["report"]; origin: string; requestPlan: RequestPlan; action: ActionState }) {
  const navigation = useRecordNavigation();
  const [draft, setDraft] = useState<PlanDraft>(initialDraft);
  const [errors, setErrors] = useState<PlanDraftErrors>();
  const [reviewed, setReviewed] = useState<ReproductionPlan>();
  const [submitted, setSubmitted] = useState<Id<"runs">>();
  const [announcement, setAnnouncement] = useState("");
  const [recordVideo, setRecordVideo] = useState(false);
  const [videoSafeTarget, setVideoSafeTarget] = useState(false);
  const nextId = useRef(2);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  function edit(next: PlanDraft) {
    if (action.disabled) return;
    setDraft(next); setErrors(undefined); setReviewed(undefined);
    setAnnouncement("Plan changed. Review the complete plan again before requesting approval.");
  }
  function update(id: string, patch: Partial<PlanDraftAction>) { edit({ ...draft, actions: draft.actions.map((row) => row.id === id ? { ...row, ...patch } : row) }); }
  function move(index: number, direction: -1 | 1) {
    const rows = [...draft.actions];
    const destination = index + direction;
    if (destination < 0 || destination >= rows.length) return;
    [rows[index], rows[destination]] = [rows[destination], rows[index]];
    edit({ ...draft, actions: rows });
    requestAnimationFrame(() => document.getElementById(`${rows[destination].id}-kind`)?.focus());
  }
  function remove(index: number) {
    if (action.disabled || draft.actions.length <= 1) return;
    const rows = draft.actions.filter((_, position) => position !== index);
    edit({ ...draft, actions: rows });
    requestAnimationFrame(() => document.getElementById(`${rows[Math.min(index, rows.length - 1)].id}-kind`)?.focus());
  }
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.disabled) return;
    const result = validatePlanDraft(origin, draft);
    if (recordVideo && !videoSafeTarget) return;
    if (!result.ok) {
      setReviewed(undefined); setErrors(result.errors);
      requestAnimationFrame(() => document.getElementById("plan-errors")?.focus());
      return;
    }
    setErrors(undefined); setReviewed(result.plan); setAnnouncement("Plan validated for review. Nothing has been saved or executed.");
    requestAnimationFrame(() => reviewHeading.current?.focus());
  }
  async function request() {
    if (!reviewed || submitted || action.disabled || recordVideo && !videoSafeTarget) return;
    const snapshot = reviewed;
    let runId: Id<"runs"> | undefined;
    if (await action.perform(async () => { runId = await requestPlan({ reportId: report._id, path: snapshot.path, actions: snapshot.actions, ...(recordVideo ? { recordVideo: true as const, videoSafeTarget: true as const } : {}) }); }, "Run requested. Awaiting independent approval. No browser was started.")) {
      setSubmitted(runId); setAnnouncement("Immutable plan saved. A different admin must approve it before execution.");
      requestAnimationFrame(() => document.getElementById("requested-plan-heading")?.focus());
    }
  }
  if (submitted && reviewed) return <section className="report-subsection" aria-labelledby="requested-plan-heading"><h3 id="requested-plan-heading" tabIndex={-1}>Plan requested, awaiting approval</h3><p className="supporting">A different admin or owner must approve these saved steps before a worker can pick them up. Ask a teammate to review the request in Approval queue.</p><details><summary>Request identifier</summary><p className="supporting">Run ID: <code className="wrap-identifier">{submitted}</code></p></details><PlanPreview plan={reviewed} /><div className="form-actions">{navigation && <button type="button" className="button button-primary" disabled={action.disabled} onClick={() => navigation.openRun(submitted)}>Open request</button>}<button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setSubmitted(undefined); setReviewed(undefined); setDraft(initialDraft()); setRecordVideo(false); setVideoSafeTarget(false); setAnnouncement("New local draft opened. The previous run is unchanged."); requestAnimationFrame(() => document.getElementById("plan-path")?.focus()); }}>Prepare another plan</button></div></section>;
  return <section className="report-subsection" aria-labelledby="plan-editor-heading">
    <div className="section-heading"><h3 id="plan-editor-heading" tabIndex={-1}>Reproduction plan</h3><p>Write the steps and expected results, preview the plan, then request a teammate&apos;s approval. Nothing runs while you prepare it.</p></div>
    <details className="plan-guidance"><summary>Supported steps and limits</summary><p className="supporting">Choose a path, then 1 to 12 ordered actions. Include at least one assertion. Drafts stay in this view only and are discarded when you leave.</p><p className="supporting">No arbitrary selectors, JavaScript, credentials, downloads, cross-origin navigation, or mutating network requests.</p></details>
    <p role="status" className="supporting plan-announcement">{announcement}</p>
    {errors && <div className="notice notice-danger" role="alert" id="plan-errors" tabIndex={-1}><div><strong>Review the marked plan fields.</strong>{errors.origin && <p>{errors.origin}</p>}{errors.path && <p>{errors.path}</p>}{errors.actions && <p>{errors.actions}</p>}{Object.keys(errors.fields).length > 0 && <p>Each action needs a valid test ID, and assertions need expected text.</p>}</div></div>}
    <form className="plan-editor-form" onSubmit={review} noValidate aria-busy={action.pending}>
      <fieldset disabled={action.disabled}>
        <div className="field"><label htmlFor="plan-path">Relative path</label><p className="supporting wrap-identifier">On <code>{origin}</code></p><input id="plan-path" value={draft.path} autoComplete="off" spellCheck={false} maxLength={300} required onChange={(event) => edit({ ...draft, path: event.target.value })} aria-invalid={Boolean(errors?.path)} aria-describedby={`plan-path-hint${errors?.path ? " plan-path-error" : ""}`} /><p id="plan-path-hint" className="supporting">Start with /. Paths cannot include query strings, fragments, encoded characters, or backslashes.</p>{errors?.path && <p id="plan-path-error" className="field-error">{errors.path}</p>}</div>
        <ol className="plan-editor-steps" aria-label="Plan actions">{draft.actions.map((row, index) => <li key={row.id} className="plan-editor-step">
          <div className="plan-step-toolbar"><h4>Action {index + 1}</h4><div className="plan-order-actions"><button type="button" className="button button-secondary button-compact" disabled={action.disabled || index === 0} aria-label={`Move action ${index + 1} up`} onClick={() => move(index, -1)}>Up</button><button type="button" className="button button-secondary button-compact" disabled={action.disabled || index === draft.actions.length - 1} aria-label={`Move action ${index + 1} down`} onClick={() => move(index, 1)}>Down</button><button type="button" className="button button-danger-outline button-compact" disabled={action.disabled || draft.actions.length === 1} aria-label={`Remove action ${index + 1}`} onClick={() => remove(index)}>Remove</button></div></div>
          <div className="plan-action-fields"><div className="field"><label htmlFor={`${row.id}-kind`}>Action type<span className="sr-only"> for action {index + 1}</span></label><Dropdown id={`${row.id}-kind`} value={row.kind} options={[{ value: "click", label: "Click" }, { value: "assert_text", label: "Assert text" }]} disabled={action.disabled} onValueChange={(value) => update(row.id, { kind: value as PlanDraftAction["kind"] })} /></div><div className="field"><label htmlFor={`${row.id}-testid`}>Test ID<span className="sr-only"> for action {index + 1}</span></label><input id={`${row.id}-testid`} value={row.testId} autoComplete="off" spellCheck={false} maxLength={64} required onChange={(event) => update(row.id, { testId: event.target.value })} aria-invalid={Boolean(errors?.fields[row.id]?.testId)} aria-describedby={`${row.id}-testid-hint${errors?.fields[row.id]?.testId ? ` ${row.id}-testid-error` : ""}`} /><p id={`${row.id}-testid-hint`} className="supporting">The data-testid value, not CSS. Letters, numbers, underscores, and hyphens only.</p>{errors?.fields[row.id]?.testId && <p id={`${row.id}-testid-error`} className="field-error">{errors.fields[row.id].testId}</p>}</div></div>
          {row.kind === "assert_text" && <div className="field"><label htmlFor={`${row.id}-expected`}>Expected text<span className="sr-only"> for action {index + 1}</span></label><textarea id={`${row.id}-expected`} value={row.expected} maxLength={300} rows={2} required onChange={(event) => update(row.id, { expected: event.target.value })} aria-invalid={Boolean(errors?.fields[row.id]?.expected)} aria-describedby={`${row.id}-expected-hint${errors?.fields[row.id]?.expected ? ` ${row.id}-expected-error` : ""}`} /><p id={`${row.id}-expected-hint`} className="supporting">1 to 300 characters. Whitespace is preserved.</p>{errors?.fields[row.id]?.expected && <p id={`${row.id}-expected-error`} className="field-error">{errors.fields[row.id].expected}</p>}</div>}
        </li>)}</ol>
        <div className="video-consent"><label className="attestation"><input type="checkbox" checked={recordVideo} onChange={event => { setRecordVideo(event.target.checked); setVideoSafeTarget(false); edit(draft); }} /><span>Record a private replay video</span></label><p className="supporting">Optional video of the approved replay in a fresh signed-out browser, without audio, up to 90 seconds. The recording uploader and admins or owners can inspect quarantine. A different admin or owner must watch the whole clip before sharing it with the team. Clips expire after seven days.</p>{recordVideo && <label className="attestation"><input type="checkbox" checked={videoSafeTarget} onChange={event => { setVideoSafeTarget(event.target.checked); edit(draft); }} /><span>I am authorized to record this target and confirm it is safe to show without private data, credentials or signed-in content.</span></label>}</div>
        <div className="plan-editor-actions"><button type="button" className="button button-secondary" disabled={action.disabled || draft.actions.length >= 12} onClick={() => { const id = `step-${nextId.current++}`; edit({ ...draft, actions: [...draft.actions, { id, kind: "assert_text", testId: "", expected: "" }] }); requestAnimationFrame(() => document.getElementById(`${id}-kind`)?.focus()); }}>Add action</button><span className="supporting">{draft.actions.length} of 12 actions</span><button type="submit" className="button button-primary" disabled={action.disabled || recordVideo && !videoSafeTarget}>Validate and preview</button></div>
      </fieldset>
    </form>
    {reviewed && <section className="report-subsection" aria-labelledby="plan-review-heading"><div className="section-heading"><h3 id="plan-review-heading" ref={reviewHeading} tabIndex={-1}>Review this exact plan</h3><p>Validated locally, not yet saved or approved. Any editor change removes this preview and requires another review.</p></div><PlanPreview plan={reviewed} /><p className="supporting">Replay video: {recordVideo ? "included in this approval request, private until independently reviewed" : "not requested"}.</p><p className="supporting">Requesting saves this snapshot as an immutable run awaiting a different admin&apos;s approval. It does not approve, pair a worker, claim, or execute anything.</p><div className="form-actions"><button type="button" className="button button-primary" disabled={action.disabled} onClick={request}>{action.pending ? "Requesting approval…" : "Request independent approval"}</button></div></section>}
  </section>;
}
