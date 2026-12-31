"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionArgs } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { buildPlan, safePath, type ReproductionPlan } from "@/lib/domain/plan";
import { can } from "@/lib/domain/permissions";
import { verificationLabels } from "@/lib/domain/verification";
import { runStateLabels } from "@/lib/domain/run-inspection";
import { participantLabels } from "@/lib/ui/participant-labels";
import { PlanPreview } from "./plan-preview";
import { ConfirmSettingsChange } from "./settings-feedback";
import { RecordedTime } from "./runs-section";
import type { ProposalAction } from "./proposals-section";
import type { ReadState, VerificationData, VisibleMembership } from "./types";

export type VerificationRequest = FunctionArgs<typeof api.verification.request>;
export const verificationMessages = {
  VERIFICATION_CHANGED: "The original evidence changed after review. Previous verification context is hidden; reload and inspect the source before making a new request.",
  INVALID_VERIFICATION_CONTEXT: "The original mismatch, immutable actions, independent approval or verification context could not be validated. Reload and inspect the records.",
  EXPLICIT_VERIFICATION_REVIEW_REQUIRED: "Preview the exact same-target plan and explicitly review the new independent-approval request before submitting.",
};
const blocks: Record<NonNullable<VerificationData["requestBlock"]>, string> = {
  role: "Your access is read-only here. Developers and above may request verification; a different current admin or owner must approve it.",
  source_passed: "The original assertions already passed. There is no recorded original mismatch to verify through this flow.",
  target_disabled: "The original target is currently disabled. An admin must review it before a new verification request.",
  invalid_source: "A completed, independently approved original observation could not be validated. Request and comparison content are withheld.",
  child: "This is a verification run. Its original is shown below; new verification requests must start from the original mismatch, not from a verification chain.",
};
type RunId = VerificationData["runId"];
type Requester = (args: VerificationRequest) => Promise<RunId>;

export function VerificationUnavailable() {
  return <div className="settings-empty" role="alert"><h4>Verification unavailable</h4><p className="supporting">We couldn’t confirm your access or load the original evidence and verification records. Previous comparisons and request controls are hidden. Check your sign-in, then reload and reopen the run.</p><a href="/app">Reload workspace</a></div>;
}

export function VerificationSection({ membership, runId, selected, onSelect, state, action, request }: { membership: VisibleMembership; runId: RunId; selected?: RunId; onSelect: (id: RunId | undefined) => void; state: ReadState<VerificationData>; action: ProposalAction; request: Requester }) {
  const invalid = state.kind === "ready" && (state.data.teamId !== membership.team._id || state.data.runId !== runId || (state.data.comparison && (state.data.comparison.sourceRunId !== state.data.sourceRunId || state.data.comparison.runId !== (selected ?? runId))));
  const data = state.kind === "ready" && !invalid ? state.data : undefined;
  function select(id: RunId | undefined) { if (!action.disabled) { onSelect(id); requestAnimationFrame(() => document.getElementById("verification-heading")?.focus()); } }
  return <section className="report-subsection verification-section" aria-labelledby="verification-heading">
    <h3 id="verification-heading" tabIndex={-1}>Verification</h3>
    <p className="supporting verification-intro">Compare a new independently approved run against an original mismatch. Same registered target, unchanged actions and assertions; only the fixed path is chosen. No execution starts here.</p>
    {action.problem?.blocked ? <p className="supporting">Verification context is hidden while the request is reconciled. Reload and inspect current records; no request was replayed.</p> : invalid || state.kind === "error" ? <VerificationUnavailable /> : !data ? <p role="status" aria-busy="true">Loading verification relationships and recorded observations…</p> : <>
      <dl className="queue-context"><div><dt>Original run ID</dt><dd><code>{data.sourceRunId}</code></dd></div><div><dt>Original path</dt><dd><code>{data.source?.plan.path ?? "Unavailable"}</code></dd></div></dl>
      {data.requestBlock && <p className="supporting">{blocks[data.requestBlock]}</p>}
      {data.canRequest && can(membership.role, "report:write") && data.source && <VerificationForm key={JSON.stringify([membership.team._id, membership.role, data.sourceRunId, data.source])} membership={membership} data={data} action={action} request={request} />}
      {data.source && <>
        {data.comparison ? <><div className="settings-toolbar"><h4>Recorded assertion comparison</h4>{selected && <button className="button button-secondary" type="button" disabled={action.disabled} onClick={() => select(undefined)}>Back to verification list</button>}</div><VerificationComparison data={data} /></> : <>
          <p className="supporting verification-window">{data.entries.length} verification {data.entries.length === 1 ? "record" : "records"} shown, newest requests first. This is a bounded window, not a total count.</p>
          {data.hasMore && <p role="status" className="supporting">Only the newest 20 verification requests are shown. A selected comparison is read independently of this window; reloading does not expand it.</p>}
          {!data.entries.length ? <div className="settings-empty"><h4>No verification requests recorded</h4><p className="supporting">An explicit request creates only an awaiting-approval run, not a passing result.</p></div> : <ul className="settings-list" aria-label="Related verification runs">{data.entries.map((entry) => <li key={entry.runId} className="settings-row"><div className="settings-row-content"><h4>{runStateLabels[entry.status]}</h4><code>{entry.runId}</code><code>{entry.path ?? "Validated path unavailable"}</code><p className="supporting">Requested <RecordedTime value={entry.requestedAt} /></p></div><button type="button" className="button button-secondary" disabled={action.disabled} aria-label={`Compare verification ${entry.runId}`} onClick={() => select(entry.runId)}>Compare assertions</button></li>)}</ul>}
        </>}
      </>}
    </>}
    <p className="supporting verification-footnote">Verified assertions describe recorded results only. They do not prove a fix was applied or deployed, or independently confirm the runner’s report. Opening this comparison does not load screenshots.</p>
  </section>;
}

function VerificationForm({ membership, data, action, request }: { membership: VisibleMembership; data: VerificationData; action: ProposalAction; request: Requester }) {
  const [open, setOpen] = useState(false), [path, setPath] = useState("");
  const [preview, setPreview] = useState<ReproductionPlan>(), [reviewed, setReviewed] = useState(false), [confirm, setConfirm] = useState(false), [confirmed, setConfirmed] = useState(false), [error, setError] = useState("");
  const active = useRef(false), heading = useRef<HTMLHeadingElement>(null), input = useRef<HTMLInputElement>(null), trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  function close() { if (action.disabled) return; setOpen(false); setPath(""); setPreview(undefined); setReviewed(false); setConfirm(false); setConfirmed(false); setError(""); requestAnimationFrame(() => trigger.current?.focus()); }
  async function submit() {
    if (!data.source || !data.canRequest || !preview || !reviewed || action.disabled || confirmed) return;
    const ok = await action.perform(() => request({ teamId: membership.team._id, sourceRunId: data.sourceRunId, fixedPath: preview.path, expectedSource: data.source!, reviewedAsNewRun: true }), "Verification requested, awaiting a different admin or owner's approval. No browser was started and no assertion outcome was invented.");
    if (ok && active.current) { setConfirmed(true); setConfirm(false); }
  }
  return <div className="verification-request">
    {!open ? <button ref={trigger} type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setOpen(true); requestAnimationFrame(() => input.current?.focus()); }}>Request verification</button> : <>
      <div className="settings-toolbar"><h4>New verification request</h4><button className="button button-secondary" type="button" disabled={action.disabled} onClick={close}>Close verification request</button></div>
      <p className="supporting">Original target: <strong>{data.source!.targetName}</strong> <code>{data.source!.targetOrigin}</code>. Choose the fixed path explicitly, including the same path if the application was updated. This does not inspect or apply that update.</p>
      {!confirmed ? <form onSubmit={(event) => { event.preventDefault(); if (action.disabled) return; try { const plan = buildPlan({ ...data.source!.plan, path: safePath(path) }); setPreview(plan); setReviewed(false); setError(""); requestAnimationFrame(() => heading.current?.focus()); } catch { setError("Use a relative path beginning with /, using only letters, numbers, slashes, underscores or hyphens (maximum 300 characters)."); setPreview(undefined); setReviewed(false); input.current?.focus(); } }}>
        <div className="field"><label htmlFor="verification-path">Fixed path on the same target</label><input ref={input} id="verification-path" value={path} maxLength={300} disabled={action.disabled} aria-invalid={Boolean(error)} aria-describedby="verification-path-hint" onChange={(event) => { setPath(event.target.value); setPreview(undefined); setReviewed(false); setConfirm(false); setError(""); }} /><p className="supporting" id="verification-path-hint">No other origin, query string, fragment or encoded characters. All original click/assert-text actions are copied without editing.</p>{error && <p role="alert" className="field-error">{error}</p>}</div>
        <button type="submit" className="button button-secondary" disabled={action.disabled}>Preview verification plan</button>
        {preview && <div className="verification-preview"><h4 ref={heading} tabIndex={-1}>Exact verification plan</h4><PlanPreview plan={preview} /><label className="attestation queue-attestation"><input type="checkbox" checked={reviewed} disabled={action.disabled} onChange={(event) => setReviewed(event.target.checked)} /><span>I reviewed this exact fixed path and unchanged actions/assertions against the original mismatch. This creates a new request requiring independent approval, not execution or a verified fix.</span></label><button type="button" className="button button-primary" disabled={action.disabled || !reviewed} onClick={() => setConfirm(true)}>Request independent verification approval</button></div>}
      </form> : <p role="status">Request confirmed. Inspect the new record in Approval queue; it still needs a different current admin or owner. Close this form before explicitly requesting another run.</p>}
      {confirm && preview && reviewed && !confirmed && <ConfirmSettingsChange title="Request this verification run?" confirmLabel="Confirm verification request" pendingLabel="Requesting verification…" intent="primary" pending={action.pending} onCancel={() => setConfirm(false)} onConfirm={() => { void submit(); }}><p>Team: <strong>{membership.team.name}</strong></p><p>Original run</p><code>{data.sourceRunId}</code><code>{preview.origin}</code><code>{preview.path}</code><p>{preview.actions.length} unchanged actions. This saves only a new awaiting-approval run. It does not approve, claim or execute it, pair a worker, change files or mark a fix verified. A separate independent approval can later make it eligible for an already paired, opted-in worker.</p></ConfirmSettingsChange>}
    </>}
  </div>;
}

function VerificationComparison({ data }: { data: VerificationData }) {
  const comparison = data.comparison!;
  const participant = participantLabels([comparison.requestedBy, comparison.approvedBy]);
  return <div className="verification-comparison">
    <p role="status" className={`run-outcome run-outcome-${comparison.kind === "verified" ? "success" : comparison.kind === "mismatch" ? "warning" : "neutral"}`}>{verificationLabels[comparison.kind]}</p>
    <dl className="queue-context"><div><dt>Verification run ID</dt><dd><code>{comparison.runId}</code></dd></div><div><dt>Lifecycle</dt><dd>{runStateLabels[comparison.status]}</dd></div><div><dt>Fixed path</dt><dd><code>{comparison.path ?? "Unavailable"}</code></dd></div><div><dt>Independent approval recorded by</dt><dd>{participant(comparison.approvedBy)}</dd></div><div><dt>Requested by</dt><dd>{participant(comparison.requestedBy)}</dd></div><div><dt>Finished at</dt><dd><RecordedTime value={comparison.completedAt} /></dd></div></dl>
    <p className="supporting">Participant numbers apply only to this verification run and do not indicate current team access.</p>
    {comparison.kind === "unavailable" ? <p className="supporting">Source snapshot, relationship, copied plan, approval or observations could not be validated. Assertion details are withheld rather than reconstructed.</p> : <><p className="supporting">Rows align by original action number and immutable expectation. All copied assertions must pass, including those that passed originally. Click outcomes are not individually recorded; pending/failure/cancellation never count as a passing result.</p><div className="verification-table-scroll" tabIndex={0} role="region" aria-label="Original versus verification assertions"><table className="verification-table"><thead><tr><th scope="col">Original action and expectation</th><th scope="col">Original</th><th scope="col">Verification</th></tr></thead><tbody>{comparison.rows.map((row) => <tr key={row.step}><th scope="row"><span>Action {row.step + 1}</span><code>{row.selector}</code><pre>{row.expected}</pre></th><td>{row.originalPassed ? "Passed" : "Mismatch"}</td><td>{row.verificationPassed === null ? "Not recorded" : row.verificationPassed ? "Passed" : "Mismatch"}</td></tr>)}</tbody></table></div></>}
  </div>;
}
