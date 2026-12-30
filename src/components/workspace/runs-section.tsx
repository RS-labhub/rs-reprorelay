"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Dropdown } from "@/components/ui/dropdown";
import { TextPanel } from "@/components/ui/text-panel";
import { observationLabels, runEventLabels, runStateLabels, runStates, type RunObservationKind, type RunState } from "@/lib/domain/run-inspection";
import type { ReadState, RunHistoryData, RunInspectionData, VisibleMembership } from "./types";

type RunId = RunInspectionData["run"]["runId"];
export type RunsSectionProps = {
  membership: VisibleMembership; status: RunState; onStatusChange: (status: RunState) => void;
  selected?: RunId; onSelect: (id: RunId | undefined) => void;
  history: ReadState<RunHistoryData>; detail: ReadState<RunInspectionData>;
  disabled?: boolean; denied?: boolean; feedback?: ReactNode; renderEvidence?: (run: RunInspectionData["run"]) => ReactNode;
  renderProposals?: (run: RunInspectionData["run"]) => ReactNode;
  renderVerification?: (run: RunInspectionData["run"]) => ReactNode;
};
const explanations: Record<RunObservationKind, string> = {
  not_recorded: "No completed assertion observation is recorded for this lifecycle state. Do not infer an outcome from a request, claim, or cancellation.",
  assertions_passed: "The stored assertion set passed. This is not a verified fix, an independently approved verification run, or an attestation of runner trust.",
  assertion_mismatch: "One or more approved expectations did not match. This is a completed observation, not an execution or cleanup failure.",
  execution_failed: "The worker reported an execution failure. A complete assertion outcome is not advertised, and no automatic retry is safe to assume.",
  cleanup_failed: "The worker reported a cleanup failure. A remote browser may need operator inspection; do not treat this as a clean completion or retry automatically.",
  lease_expired: "An authorized expiry transition was recorded. It does not prove a remote browser stopped or authorize another attempt.",
  unavailable: "A complete valid observation could not be established from the stored plan and result. Missing or malformed data is not a passing result.",
};

export function RecordedTime({ value }: { value: number | null }) {
  if (value === null || !Number.isFinite(value) || value < 0 || value > 8_640_000_000_000_000) return <>Not recorded</>;
  const date = new Date(value);
  return <time dateTime={date.toISOString()} title={date.toISOString()}>{date.toLocaleString()}</time>;
}

function observationTone(kind: RunObservationKind): string {
  return kind === "assertions_passed" ? "success" : kind === "assertion_mismatch" || kind === "lease_expired" ? "warning" : kind === "execution_failed" || kind === "cleanup_failed" ? "danger" : "neutral";
}

export function RunsSection({ membership, status, onStatusChange, selected, onSelect, history, detail, disabled = false, denied = false, feedback, renderEvidence, renderProposals, renderVerification }: RunsSectionProps) {
  const invalidHistory = history.kind === "ready" && (history.data.teamId !== membership.team._id || history.data.status !== status || history.data.entries.some((entry) => entry.teamId !== membership.team._id || entry.status !== status));
  const invalidDetail = detail.kind === "ready" && (detail.data.run.teamId !== membership.team._id || detail.data.run.runId !== selected);
  const unavailable = denied || (selected ? detail.kind === "error" || invalidDetail : history.kind === "error" || invalidHistory);
  function select(id: RunId | undefined) { if (disabled) return; onSelect(id); requestAnimationFrame(() => document.getElementById("runs-heading")?.focus()); }
  return <TextPanel id="runs-heading" title={selected ? "Run details" : "Runs"} focusableHeading description="Read recorded lifecycle, assertion outcomes, and audit events. This view does not approve, expire, retry, or execute runs.">
    <div className="settings-toolbar">{selected ? <><p className="supporting">Run lifecycle inspection stays read-only. Evidence and proposal decisions are separate and explicit.</p><button type="button" className="button button-secondary" disabled={disabled} onClick={() => select(undefined)}>Back to runs</button></> : <div className="field queue-filter"><label htmlFor="run-status">Run status</label><Dropdown id="run-status" value={status} disabled={disabled} onValueChange={(value) => { if (!disabled) onStatusChange(value as RunState); }} options={runStates.map((value) => ({ value, label: runStateLabels[value] }))} /></div>}</div>
    {feedback}
    {unavailable ? <RunsUnavailable /> : selected ? detail.kind !== "ready" ? <p role="status" aria-busy="true">Loading this run and its recorded timeline…</p> : <RunDetails key={selected} data={detail.data} renderEvidence={renderEvidence} renderProposals={renderProposals} renderVerification={renderVerification} /> : history.kind !== "ready" ? <p role="status" aria-busy="true">Loading the selected state&apos;s recent runs…</p> : <>
      <p className="supporting queue-window">{history.data.entries.length} {runStateLabels[status].toLowerCase()} {history.data.entries.length === 1 ? "record" : "records"} shown, newest requests first. This is a bounded window, not a total count.</p>
      {history.data.hasMore && <p role="status" className="supporting queue-window">More records exist in this state. Only the newest 50 requests are shown; reloading does not expand the window. Changing state shows a different window, not the missing older records.</p>}
      {!history.data.entries.length ? <div className="settings-empty"><h3>No runs in this view</h3><p className="supporting">Choose another lifecycle state to inspect its records. Requesting a plan and approving a run remain separate workflows.</p></div> : <ul className="settings-list" aria-label="Team runs">{history.data.entries.map((entry) => <li className="settings-row" key={entry.runId}><div className="settings-row-content"><h3>{entry.reportTitle ?? "Report context unavailable"}</h3><code>{entry.runId}</code><p className="supporting wrap-identifier">{entry.targetOrigin ?? "Validated target context unavailable"}</p><p className="supporting">Lifecycle: {runStateLabels[entry.status]} · Observation: <span className={`run-outcome run-outcome-${observationTone(entry.observationKind)}`}>{observationLabels[entry.observationKind]}</span></p><p className="supporting">Requested <RecordedTime value={entry.requestedAt} /></p></div><button type="button" className="button button-secondary" aria-label={`Inspect run ${entry.runId}`} onClick={() => select(entry.runId)}>Inspect run</button></li>)}</ul>}
    </>}
    <p className="supporting settings-footnote">All members can inspect runs under current Convex membership checks. Evidence for completed or failed runs uses separate, explicit access and review controls; it never changes a run outcome or starts execution.</p>
  </TextPanel>;
}

function RunDetails({ data: { run, events, hasMoreEvents, omittedEvents }, renderEvidence, renderProposals, renderVerification }: { data: RunInspectionData; renderEvidence?: RunsSectionProps["renderEvidence"]; renderProposals?: RunsSectionProps["renderProposals"]; renderVerification?: RunsSectionProps["renderVerification"] }) {
  return <>
    <h3 className="run-detail-title">{run.report?.title ?? "Report context unavailable"}</h3>
    {run.report && <p className="report-description">{run.report.description}</p>}
    {renderEvidence && (run.status === "completed" || run.status === "failed") && (run.report && run.target && run.plan ? renderEvidence(run) : <p className="supporting queue-window">Private evidence is hidden because this run&apos;s related context could not be validated.</p>)}
    {renderProposals && run.status === "completed" && (run.report && run.target && run.plan && ["assertions_passed", "assertion_mismatch"].includes(run.observation.kind) ? renderProposals(run) : <p className="supporting queue-window">Proposal review is hidden because this run&apos;s completed observation or related context could not be validated.</p>)}
    {renderVerification && (run.status === "completed" || run.verificationSourceRunId) && (run.report && run.target && run.plan ? renderVerification(run) : <p className="supporting queue-window">Verification is hidden because this run&apos;s related context could not be validated.</p>)}
    <dl className="queue-context">
      <div><dt>Run ID</dt><dd><code>{run.runId}</code></dd></div><div><dt>Lifecycle</dt><dd>{runStateLabels[run.status]}</dd></div>
      <div><dt>Requested by</dt><dd><code>{run.requestedBy}</code></dd></div><div><dt>Requested at</dt><dd><RecordedTime value={run.requestedAt} /></dd></div>
      <div><dt>Approved by</dt><dd><code>{run.approvedBy ?? "Not recorded"}</code></dd></div><div><dt>Approved at</dt><dd><RecordedTime value={run.approvedAt} /></dd></div>
      <div><dt>Claimed by</dt><dd><code>{run.claimedBy ?? "Not recorded"}</code></dd></div><div><dt>Lease deadline</dt><dd><RecordedTime value={run.leaseUntil} /></dd></div>
      <div><dt>Terminal transition at</dt><dd><RecordedTime value={run.completedAt} /></dd></div><div><dt>Current target</dt><dd>{run.target ? `${run.target.name} · ${run.target.enabled ? "Enabled" : "Disabled"}` : "Unavailable"}</dd></div>
    </dl>
    <LeaseNotice status={run.status} deadline={run.leaseUntil} />
    <div className="run-observation"><h3>Recorded observation</h3><p role="status" className={`run-outcome run-outcome-${observationTone(run.observation.kind)}`}>{observationLabels[run.observation.kind]}</p><p className="supporting">{explanations[run.observation.kind]}</p></div>
    <section className="report-subsection" aria-labelledby="run-actions-heading"><h3 id="run-actions-heading">Stored plan and assertion alignment</h3>
      {run.plan ? <><dl className="plan-destination"><div><dt>Stored target origin</dt><dd><code>{run.plan.origin}</code></dd></div><div><dt>Navigate to path</dt><dd><code>{run.plan.path}</code></dd></div></dl><p className="supporting queue-window">Action numbers match the immutable plan. Click and navigation outcomes are not individually recorded by this result format.</p><ol className="plan-preview-steps" aria-label="Run plan observations">{run.plan.actions.map((action, index) => {
        const assertion = run.observation.assertions?.find((item) => item.step === index);
        return <li key={index}><div className="plan-step-heading"><span className="supporting">Action {index + 1}</span><strong>{action.kind === "click" ? "Click" : "Assert text"}</strong>{action.kind === "assert_text" && <span className={`run-outcome run-outcome-${assertion ? assertion.passed ? "success" : "warning" : "neutral"}`}>{assertion ? assertion.passed ? "Passed" : "Mismatch" : "Not recorded"}</span>}</div><code>{action.selector}</code>{action.kind === "assert_text" ? <div className="expected-text"><span className="supporting">Expected text (whitespace preserved)</span><pre>{action.expected}</pre><p className="supporting">The result stores a match boolean, not the observed page text or a screenshot.</p></div> : <p className="supporting">No individual click outcome recorded.</p>}</li>;
      })}</ol></> : <p className="supporting queue-window">The stored report, target, or plan could not be validated for this team. Joined context and assertion details are hidden rather than reconstructed.</p>}
    </section>
    <section className="report-subsection" aria-labelledby="run-timeline-heading"><h3 id="run-timeline-heading">Recorded lifecycle timeline</h3><p className="supporting run-timeline-note">Up to the latest 100 entity event records, shown in recorded-time order. These are persisted audit events, not inferred milestones or proof that cleanup succeeded.</p>
      {hasMoreEvents && <p role="status" className="supporting queue-window">Older event records exist and are not shown. This bounded timeline is incomplete; reloading does not expand it.</p>}
      {omittedEvents && <p className="supporting queue-window">Unrecognized entity event records were withheld. The displayed lifecycle timeline may be incomplete.</p>}
      {!events.length ? <p className="supporting settings-empty">No recorded lifecycle events are available in this window. Run metadata is not synthesized into timeline entries.</p> : <ol className="run-timeline" aria-label="Recorded run events">{events.map((event) => <li key={event.id}><div><strong>{runEventLabels[event.kind]}</strong><p className="supporting">Actor <code>{event.actor}</code></p></div><span className="supporting"><RecordedTime value={event.at} /></span></li>)}</ol>}
    </section>
  </>;
}

function LeaseNotice({ status, deadline }: { status: RunState; deadline: number | null }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (status !== "running" || deadline === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status, deadline]);
  if (status !== "running") return null;
  return <p role="status" className="supporting run-lease-note">{deadline === null || !Number.isFinite(deadline) ? "No usable lease deadline is recorded. An authorized operator must inspect the run before any further attempt." : now >= deadline ? "Lease deadline passed locally. The persisted lifecycle is still Running; expiry has not been recorded by this view. Ask an authorized operator to inspect run and vendor state. No expiry, retry, or cleanup was triggered." : "Lease time is advisory in this browser. Only an authorized backend transition changes the run lifecycle; this page does not extend or recover the lease."}</p>;
}

export function RunsUnavailable() {
  return <div className="settings-empty" role="alert"><h3>Run inspection unavailable</h3><p className="supporting">We couldn’t confirm your access or load the run. Previous records are hidden. Check your connection and sign-in, then reload.</p><a className="button button-secondary" href="/app">Reload workspace</a><p className="supporting">Reloading does not change a run or start a worker.</p></div>;
}
