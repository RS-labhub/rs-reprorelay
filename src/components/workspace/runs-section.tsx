"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Dropdown } from "@/components/ui/dropdown";
import { TextPanel } from "@/components/ui/text-panel";
import { participantLabels } from "@/lib/ui/participant-labels";
import { observationLabels, runEventLabels, runStateLabels, runStates, type RunObservationKind, type RunHistoryFilter, type RunState } from "@/lib/domain/run-inspection";
import type { ReadState, RunHistoryData, RunInspectionData, VisibleMembership } from "./types";
import { RecordedTime, RunHistoryList, validRunHistory } from "./run-history";
import { executionStageLabels } from "@/lib/domain/dispatch";

type RunId = RunInspectionData["run"]["runId"];
export type RunsSectionProps = {
  membership: VisibleMembership; status: RunHistoryFilter; onStatusChange: (status: RunHistoryFilter) => void;
  selected?: RunId; onSelect: (id: RunId | undefined) => void;
  history: ReadState<RunHistoryData>; detail: ReadState<RunInspectionData>;
  disabled?: boolean; denied?: boolean; feedback?: ReactNode; renderEvidence?: (run: RunInspectionData["run"]) => ReactNode;
  renderProposals?: (run: RunInspectionData["run"]) => ReactNode;
  renderVerification?: (run: RunInspectionData["run"]) => ReactNode;
  renderExecution?: (run: RunInspectionData["run"]) => ReactNode;
  renderObservation?: (run: RunInspectionData["run"]) => ReactNode;
  relatedNavigation?: ReactNode;
};
const explanations: Record<RunObservationKind, string> = {
  not_recorded: "No completed assertion results are recorded. Requesting, starting or cancelling a run does not establish whether its assertions passed.",
  assertions_passed: "The recorded assertions passed. This alone does not verify a fix or independently confirm the worker's report. Verification needs a separate approval and run.",
  assertion_mismatch: "The run finished with one or more approved expectations unmet. An assertion mismatch is separate from an execution or cleanup failure.",
  execution_failed: "The worker reported an execution failure. Complete assertion results are unavailable. Ask an admin or owner to review the failure before requesting another run.",
  cleanup_failed: "The worker reported a cleanup failure. Ask an admin or owner to check whether the remote browser is still running before another attempt.",
  lease_expired: "The run's time limit was recorded as expired. This does not confirm that the remote browser stopped. Ask an admin or owner to check before requesting another run.",
  unavailable: "The saved plan and result do not provide a complete, valid observation. Ask a team owner for help; missing results cannot count as passed.",
};

export { RecordedTime } from "./run-history";

function observationTone(kind: RunObservationKind): string {
  return kind === "assertions_passed" ? "success" : kind === "assertion_mismatch" || kind === "lease_expired" ? "warning" : kind === "execution_failed" || kind === "cleanup_failed" ? "danger" : "neutral";
}

export function RunsSection({ membership, status, onStatusChange, selected, onSelect, history, detail, disabled = false, denied = false, feedback, renderEvidence, renderProposals, renderVerification, renderExecution, renderObservation, relatedNavigation }: RunsSectionProps) {
  const invalidHistory = history.kind === "ready" && !validRunHistory(history.data, membership.team._id, status);
  const invalidDetail = detail.kind === "ready" && (detail.data.run.teamId !== membership.team._id || detail.data.run.runId !== selected);
  const unavailable = denied || (selected ? detail.kind === "error" || invalidDetail : history.kind === "error" || invalidHistory);
  function select(id: RunId | undefined) { if (disabled) return; onSelect(id); requestAnimationFrame(() => document.getElementById(id ? "runs-heading" : "workspace-title")?.focus()); }
  return <TextPanel id="runs-heading" title={selected ? "Run details" : "Run history"} focusableHeading description="Track run status, assertion results and recorded events.">
    <div className="settings-toolbar">{selected ? <><p className="supporting">Opening this run does not change it. Evidence sharing, proposal review and verification each need a separate action.</p><button type="button" className="button button-secondary" disabled={disabled} onClick={() => select(undefined)}>Back to runs</button></> : <div className="field queue-filter"><label htmlFor="run-status">Run status</label><Dropdown id="run-status" value={status} disabled={disabled} onValueChange={(value) => { if (!disabled) onStatusChange(value as RunHistoryFilter); }} options={[{ value: "needs_attention", label: "Needs attention" }, ...runStates.map((value) => ({ value, label: runStateLabels[value] }))]} /></div>}</div>
    {feedback}
    {unavailable ? <RunsUnavailable /> : selected ? detail.kind !== "ready" ? <p role="status" aria-busy="true">Loading this run and its recorded timeline…</p> : <RunDetails key={selected} data={detail.data} renderEvidence={renderEvidence} renderProposals={renderProposals} renderVerification={renderVerification} renderExecution={renderExecution} renderObservation={renderObservation} relatedNavigation={relatedNavigation} /> : history.kind !== "ready" ? <p role="status" aria-busy="true">Loading recent runs with this status…</p> : <>
      <RunHistoryList data={history.data} onSelect={select} disabled={disabled} />
    </>}
    <p className="supporting settings-footnote">All team members can inspect runs. Opening evidence for a completed or failed run requires a separate action; it does not change the result, share a screenshot or start another run.</p>
  </TextPanel>;
}

function RunDetails({ data: { run, events, hasMoreEvents, omittedEvents }, renderEvidence, renderProposals, renderVerification, renderExecution, renderObservation, relatedNavigation }: { data: RunInspectionData; renderEvidence?: RunsSectionProps["renderEvidence"]; renderProposals?: RunsSectionProps["renderProposals"]; renderVerification?: RunsSectionProps["renderVerification"]; renderExecution?: RunsSectionProps["renderExecution"]; renderObservation?: RunsSectionProps["renderObservation"]; relatedNavigation?: ReactNode }) {
  const participant = participantLabels([run.requestedBy, run.approvedBy, run.claimedBy, ...events.map(event => event.actor)]);
  const unmet = run.observation.kind === "assertion_mismatch" ? run.plan?.actions.flatMap((action, index) => action.kind === "assert_text" && run.observation.assertions?.some(assertion => assertion.step === index && !assertion.passed) ? [{ ...action, step: index + 1 }] : []) ?? [] : [];
  return <>
    <h3 className="run-detail-title">{run.report?.title ?? "Report unavailable"}</h3>
    {run.status === "running" && run.progress && <div role="status"><p>Last recorded stage: {executionStageLabels[run.progress.stage]}.</p><p className="supporting">Reported at <RecordedTime value={run.progress.at} />. Stages describe worker reports, not individual browser-step results or confirmed current activity.</p></div>}
    <section className="run-observation" aria-labelledby="run-outcome-heading">
      <h3 id="run-outcome-heading">Run outcome</h3>
      <p role="status" className={`run-outcome run-outcome-${observationTone(run.observation.kind)}`}>{observationLabels[run.observation.kind]}</p>
      <p className="supporting">{explanations[run.observation.kind]}</p>
      {(run.status === "completed" || run.status === "failed") && renderObservation?.(run)}
      {unmet.length > 0 && <><h4>Unmet expectations</h4><ol className="plan-preview-steps run-unmet-expectations" aria-label="Unmet expectations">{unmet.map(action => <li key={action.step}>
        <strong>Step {action.step}: text did not match</strong><code>{action.selector}</code>
        <div className="expected-text"><span className="supporting">Expected text (whitespace preserved)</span><pre>{action.expected}</pre></div>
        <dl className="run-recorded-fields"><div><dt>Observed text</dt><dd>Not recorded</dd></div></dl>
      </li>)}</ol></>}
      {run.status === "failed" && <><dl className="run-recorded-fields"><div><dt>Failure step</dt><dd>Not recorded</dd></div></dl><p className="supporting">The failure record does not identify a browser step. Missing assertion results do not establish a product mismatch.</p></>}
      {(run.status === "completed" || run.status === "failed") && <><dl className="run-recorded-fields"><div><dt>Images in assertion results</dt><dd>Not recorded</dd></div></dl><p className="supporting">Assertion results contain match booleans only. Check Private evidence below for separately supplied images available to you; no image opens automatically.</p></>}
    <p className="supporting run-next-action"><strong>Status: {runStateLabels[run.status]}.</strong> {run.status === "awaiting_approval" ? "Next: a different admin or owner reviews this request in Approval queue. Only the oldest 50 waiting requests appear there." : run.status === "queued" ? "Next: an enabled, paired worker must pick up this approved plan. Waiting here does not start a browser." : run.status === "running" ? "Next: wait for the worker to record the result. Closing this view does not stop the run." : run.status === "cancelled" ? "This request was cancelled before a worker picked it up. Open the report if another plan is needed." : run.status === "failed" ? "Next: ask an admin or owner to review the failure and browser cleanup before requesting another run." : "Next: review the recorded assertions and any available evidence. A completed run alone does not verify a fix."}</p>
      {relatedNavigation}
    </section>
    {renderExecution?.(run)}
    <LeaseNotice status={run.status} deadline={run.leaseUntil} />
    {run.report && <p className="report-description">{run.report.description}</p>}
    {renderEvidence && (run.status === "completed" || run.status === "failed") && (run.report && run.target && run.plan ? renderEvidence(run) : <p className="supporting queue-window">Private evidence is hidden because the report, approved app or plan could not be confirmed for this run. Ask a team owner for help.</p>)}
    {renderProposals && run.status === "completed" && (run.report && run.target && run.plan && ["assertions_passed", "assertion_mismatch"].includes(run.observation.kind) ? renderProposals(run) : <p className="supporting queue-window">Proposal review is hidden because this run&apos;s report, approved app, plan or completed result could not be confirmed. Ask a team owner for help.</p>)}
    {renderVerification && (run.status === "completed" || run.verificationSourceRunId) && (run.report && run.target && run.plan ? renderVerification(run) : <p className="supporting queue-window">Verification is hidden because the report, approved app or plan could not be confirmed for this run. Ask a team owner for help.</p>)}
    <dl className="queue-context">
      <div><dt>Status</dt><dd>{runStateLabels[run.status]}</dd></div><div><dt>Requested at</dt><dd><RecordedTime value={run.requestedAt} /></dd></div>
      <div><dt>Approved at</dt><dd><RecordedTime value={run.approvedAt} /></dd></div><div><dt>Run time limit</dt><dd><RecordedTime value={run.leaseUntil} /></dd></div>
      <div><dt>Finished at</dt><dd><RecordedTime value={run.completedAt} /></dd></div><div><dt>Approved app</dt><dd>{run.target?.name ?? "Unavailable"}</dd></div>
    </dl>
    <details className="report-subsection"><summary>Run identifiers and attribution</summary><dl className="queue-context">
      <div><dt>Run ID</dt><dd><code className="wrap-identifier">{run.runId}</code></dd></div>
      <div><dt>Requested by</dt><dd>{participant(run.requestedBy)}</dd></div>
      <div><dt>Approved by</dt><dd>{participant(run.approvedBy)}</dd></div>
      <div><dt>Picked up by</dt><dd>{participant(run.claimedBy)}</dd></div>
    </dl></details>
    <p className="supporting">Participant numbers apply only to this run and do not indicate current team access.</p>
    <section className="report-subsection" aria-labelledby="run-actions-heading"><h3 id="run-actions-heading">Plan and assertion results</h3>
      {run.plan ? <><dl className="plan-destination"><div><dt>Planned app origin</dt><dd><code>{run.plan.origin}</code></dd></div><div><dt>Navigate to path</dt><dd><code>{run.plan.path}</code></dd></div></dl><p className="supporting queue-window">Actions stay in their saved order. Individual click and navigation results are not recorded.</p><ol className="plan-preview-steps" aria-label="Run plan observations">{run.plan.actions.map((action, index) => {
        const assertion = run.observation.assertions?.find((item) => item.step === index);
        return <li key={index}><div className="plan-step-heading"><span className="supporting">Action {index + 1}</span><strong>{action.kind === "click" ? "Click" : "Assert text"}</strong>{action.kind === "assert_text" && <span className={`run-outcome run-outcome-${assertion ? assertion.passed ? "success" : "warning" : "neutral"}`}>{assertion ? assertion.passed ? "Passed" : "Mismatch" : "Not recorded"}</span>}</div><code>{action.selector}</code>{action.kind === "assert_text" ? <div className="expected-text"><span className="supporting">Expected text (whitespace preserved)</span><pre>{action.expected}</pre><dl className="run-recorded-fields"><div><dt>Observed text</dt><dd>Not recorded</dd></div></dl></div> : <><p className="supporting">No individual click outcome recorded.</p><dl className="run-recorded-fields"><div><dt>Click result</dt><dd>Not recorded</dd></div></dl></>}</li>;
      })}</ol></> : <p className="supporting queue-window">The report, approved app or plan could not be confirmed for this team. Plan and assertion details are hidden. Ask a team owner for help.</p>}
    </section>
    <section className="report-subsection" aria-labelledby="run-timeline-heading"><h3 id="run-timeline-heading">Recorded lifecycle timeline</h3><p className="supporting run-timeline-note">The latest 100 recorded events for this run, in time order. Events alone do not confirm successful browser cleanup.</p>
      {hasMoreEvents && <p role="status" className="supporting queue-window">Older event records exist and are not shown. Reloading will not show more than the latest 100.</p>}
      {omittedEvents && <p className="supporting queue-window">Some event records could not be displayed. This timeline may be incomplete.</p>}
      {!events.length ? <p className="supporting settings-empty">No recorded events are available for this run. No timeline entries have been inferred from its current status.</p> : <ol className="run-timeline" aria-label="Recorded run events">{events.map((event) => <li key={event.id}><div><strong>{runEventLabels[event.kind]}</strong><p className="supporting">{participant(event.actor)}</p></div><span className="supporting"><RecordedTime value={event.at} /></span></li>)}</ol>}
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
  return <p role="status" className="supporting run-lease-note">{deadline === null || !Number.isFinite(deadline) ? "No usable run time limit is recorded. Ask an admin or owner to check the run and remote browser before another attempt." : now >= deadline ? "The run time limit has passed on this device. Its recorded status is still Running. Ask an admin or owner to check the run and remote browser before another attempt. This page has not stopped, expired or restarted the run." : "The time limit shown here is advisory. This page cannot extend it, stop the remote browser or restart the run; its recorded status will update when a change is confirmed."}</p>;
}

export function RunsUnavailable() {
  return <div className="settings-empty" role="alert"><h3>Run inspection unavailable</h3><p className="supporting">We couldn’t confirm your access or load the run. Previous records are hidden. Check your connection and sign-in, then reload.</p><a className="button button-secondary" href="/app">Reload workspace</a><p className="supporting">Reloading does not change a run or start a worker.</p></div>;
}
