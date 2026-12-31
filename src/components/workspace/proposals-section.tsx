"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionArgs } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { displayProposalText, proposalDiffLines, proposalStatusLabels } from "@/lib/domain/proposal-review";
import { can } from "@/lib/domain/permissions";
import { participantLabels } from "@/lib/ui/participant-labels";
import { ConfirmSettingsChange, type useSettingsAction } from "./settings-feedback";
import { RecordedTime } from "./runs-section";
import type { ProposalDetailData, ProposalEntry, ProposalListData, ReadState, RunInspectionData, VisibleMembership } from "./types";

export type ProposalAction = ReturnType<typeof useSettingsAction>;
export type ProposalReviewInput = FunctionArgs<typeof api.proposals.review>;
export type ProposalReviewer = (input: ProposalReviewInput) => Promise<unknown>;
export const proposalMessages: Readonly<Record<string, string>> = {
  PROPOSAL_CHANGED: "The proposal or its evidence context changed after review. Previous content is hidden; reload and review the current snapshot before deciding again.",
  INVALID_PROPOSAL_CONTEXT: "The proposal's completed run, report, target, plan or assertion result could not be validated. Previous content is hidden; reload and inspect the run.",
  INVALID_PROPOSAL_RECORD: "This stored proposal or review history is outside the supported bounds. Its diff is withheld; reload or ask an owner to inspect the record.",
  EXPLICIT_PROPOSAL_REVIEW_REQUIRED: "Inspect the stored proposal and evidence, then explicitly confirm that your review does not apply files or verify a fix.",
};
const blockMessages: Record<NonNullable<ProposalEntry["reviewBlock"]>, string> = {
  role: "Only a different current admin or owner may accept or reject a proposal. Your current access is read-only.",
  self: "You submitted this proposal. A different current admin or owner must review it; owners have no self-review shortcut.",
  already_reviewed: "This proposal has a recorded decision and cannot be decided again. Acceptance is a review outcome, not an applied change or a verified fix.",
  invalid_record: "This proposal's stored text, base revision or review history could not be validated. Its diff and decision controls are withheld.",
};

export function ProposalsUnavailable() {
  return <div className="settings-empty" role="alert"><h4>Proposal review unavailable</h4><p className="supporting">We couldn’t confirm your access or match the proposal to this run. Previous diffs and review controls are hidden. Check your sign-in, then reload and reopen the run.</p><a href="/app">Reload workspace</a></div>;
}

export function ProposalsSection({ membership, runId, selected, onSelect, list, detail, action, review }: {
  membership: VisibleMembership; runId: RunInspectionData["run"]["runId"]; selected?: ProposalEntry["proposalId"]; onSelect: (proposalId: ProposalEntry["proposalId"] | undefined) => void;
  list: ReadState<ProposalListData>; detail: ReadState<ProposalDetailData>; action: ProposalAction; review: ProposalReviewer;
}) {
  const invalidList = list.kind === "ready" && (list.data.teamId !== membership.team._id || list.data.runId !== runId || list.data.entries.some((entry) => entry.teamId !== membership.team._id || entry.runId !== runId || entry.applicationState !== "not_applied_by_app"));
  const invalidDetail = detail.kind === "ready" && (detail.data.proposal.teamId !== membership.team._id || detail.data.proposal.runId !== runId || detail.data.proposal.proposalId !== selected || detail.data.proposal.applicationState !== "not_applied_by_app");
  const unavailable = selected ? detail.kind === "error" || invalidDetail : list.kind === "error" || invalidList;
  function select(id: ProposalEntry["proposalId"] | undefined) { if (!action.disabled) { onSelect(id); requestAnimationFrame(() => document.getElementById(id ? "proposal-review-heading" : "patch-proposals-heading")?.focus()); } }
  return <section className="report-subsection proposal-section" aria-labelledby="patch-proposals-heading">
    <h3 id="patch-proposals-heading" tabIndex={-1}>Patch proposals</h3>
    <p className="supporting proposal-intro">Stored suggestions only. Accepted does not mean applied, merged, deployed or verified. This app has no file-application action and has not checked the current repository.</p>
    {selected && <div className="settings-toolbar proposal-toolbar"><p className="supporting">Reviewing one stored snapshot for this run.</p><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => select(undefined)}>Back to proposals</button></div>}
    {action.problem?.blocked ? <p className="supporting proposal-intro">Proposal content is hidden while the request is reconciled. Reload and inspect current records; no decision was replayed.</p> : unavailable ? <ProposalsUnavailable /> : selected ? detail.kind !== "ready" ? <p role="status" aria-busy="true">Loading this proposal and its evidence snapshot…</p> : <ProposalReview key={JSON.stringify(detail.data)} membership={membership} data={detail.data} action={action} review={review} /> : list.kind !== "ready" ? <p role="status" aria-busy="true">Loading stored proposal metadata, not applying files…</p> : <>
      <p className="supporting proposal-window">{list.data.entries.length} proposal {list.data.entries.length === 1 ? "record" : "records"} shown, newest first. This is a bounded window, not a total count.</p>
      {list.data.hasMore && <p role="status" className="supporting proposal-window">Older proposal records exist. Only the newest 50 in this run are shown; reloading does not expand the window. An already selected proposal is inspected independently of this window.</p>}
      {!list.data.entries.length ? <div className="settings-empty"><h4>No stored proposals for this run</h4><p className="supporting">Only saved suggestions appear here. Suggestions are not generated automatically, and reviewing them does not read or change repository files.</p></div> : <ul className="settings-list" aria-label="Run patch proposals">{list.data.entries.map((entry) => <li className="settings-row" key={entry.proposalId}><div className="settings-row-content"><h4>{entry.summary ? displayProposalText(entry.summary) : "Proposal content unavailable"}</h4><p className="supporting proposal-status">{proposalStatusLabels[entry.status]} · Not applied by this app</p><code>{entry.proposalId}</code><p className="supporting">Supplied base revision <code>{entry.baseCommit ?? "Unavailable"}</code></p><p className="supporting">Submitted <RecordedTime value={entry.createdAt} /></p></div><button type="button" className="button button-secondary" disabled={action.disabled} aria-label={`Inspect proposal ${entry.proposalId}`} onClick={() => select(entry.proposalId)}>Inspect proposal</button></li>)}</ul>}
    </>}
  </section>;
}

function ProposalReview({ membership, data: { proposal, snapshot }, action, review }: { membership: VisibleMembership; data: ProposalDetailData; action: ProposalAction; review: ProposalReviewer }) {
  const participant = participantLabels([proposal.proposedBy, proposal.reviewedBy]);
  const [reviewed, setReviewed] = useState(false);
  const [confirm, setConfirm] = useState<"accepted" | "rejected">();
  const [confirmed, setConfirmed] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const active = useRef(false);
  useEffect(() => { active.current = true; title.current?.focus(); return () => { active.current = false; }; }, []);
  const eligible = proposal.canReview && can(membership.role, "proposal:review") && snapshot !== null && proposal.status === "pending_review";
  async function decide() {
    if (!confirm || !snapshot || !eligible || !reviewed || action.disabled || confirmed) return;
    const decision = confirm;
    const ok = await action.perform(() => review({ teamId: membership.team._id, runId: proposal.runId, proposalId: proposal.proposalId, decision, reviewedAsInert: true, expectedSnapshot: snapshot }), decision === "accepted" ? "Proposal accepted as an inert review decision. No files were applied, merged, deployed or verified." : "Proposal rejected as an inert review decision. No files were changed and no browser was executed.");
    if (ok && active.current) { setConfirmed(true); setConfirm(undefined); }
  }
  const lines = snapshot ? proposalDiffLines(snapshot.diff) : [];
  return <div className="proposal-review">
    <h4 id="proposal-review-heading" ref={title} tabIndex={-1}>Review stored proposal</h4>
    <p className="proposal-summary">{snapshot ? displayProposalText(snapshot.summary) : "Proposal content unavailable"}</p>
    <p className="supporting proposal-status">Review decision: <strong>{proposalStatusLabels[proposal.status]}</strong>. Not applied by this app; external repository state has not been checked.</p>
    <dl className="queue-context proposal-context"><div><dt>Proposal ID</dt><dd><code>{proposal.proposalId}</code></dd></div><div><dt>Evidence run ID</dt><dd><code>{proposal.runId}</code></dd></div><div><dt>Submitted by</dt><dd>{participant(proposal.proposedBy)}</dd></div><div><dt>Submitted at</dt><dd><RecordedTime value={proposal.createdAt} /></dd></div><div><dt>Reviewed by</dt><dd>{participant(proposal.reviewedBy)}</dd></div><div><dt>Reviewed at</dt><dd><RecordedTime value={proposal.reviewedAt} /></dd></div><div className="proposal-full-width"><dt>Supplied full base revision (repository unverified)</dt><dd><code>{snapshot?.baseCommit ?? "Unavailable"}</code></dd></div></dl>
    <p className="supporting">Participant numbers apply only to this proposal and do not indicate current team access.</p>
    {proposal.reviewBlock && <p className="supporting">{blockMessages[proposal.reviewBlock]}</p>}
    {!snapshot ? <p className="supporting">No complete bounded proposal snapshot is available. Its content has not been reconstructed.</p> : <>
      <h4>Stored diff text</h4><p id="proposal-diff-hint" className="supporting">Inert plain text, not an executable patch. File-header and +/− markers remain visible; control/bidirectional characters are escaped as Unicode and CRLF line endings display as LF. Applicability, paths, authorship and the supplied revision have not been verified against repository files.</p>
      <pre className="proposal-diff" tabIndex={0} role="region" aria-label="Stored proposal diff" aria-describedby="proposal-diff-hint"><code>{lines.map((line, index) => <span className={`proposal-line-${line.kind}`} key={index}>{line.text}{index < lines.length - 1 ? "\n" : ""}</span>)}</code></pre>
      <div className="proposal-evidence"><h4>Recorded evidence context</h4><p>{displayProposalText(snapshot.reportTitle)}</p><p className="supporting report-description">{displayProposalText(snapshot.reportDescription)}</p><dl className="queue-context"><div><dt>Report ID</dt><dd><code>{snapshot.reportId}</code></dd></div><div><dt>Target ID</dt><dd><code>{snapshot.targetId}</code></dd></div><div><dt>Current target</dt><dd>{displayProposalText(snapshot.targetName)} · {snapshot.targetEnabled ? "Enabled" : "Disabled historical target"}</dd></div><div><dt>Approved origin and path</dt><dd><code>{snapshot.targetOrigin}</code><code>{snapshot.plan.path}</code></dd></div></dl>
        <p className="supporting">Completed run observations are not proof that this suggestion works. No screenshot is fetched, no repository snapshot is read, and acceptance never marks a fix verified.</p>
        <ol className="plan-preview-steps" aria-label="Proposal evidence actions">{snapshot.plan.actions.map((step, index) => {
          const observation = snapshot.result.assertions.find((item) => item.step === index);
          return <li key={index}><div className="plan-step-heading"><span className="supporting">Action {index + 1}</span><strong>{step.kind === "click" ? "Click" : "Assert text"}</strong>{step.kind === "assert_text" && <span className={`run-outcome-${observation?.passed ? "success" : "warning"}`}>{observation?.passed ? "Passed" : "Mismatch"}</span>}</div><code>{step.selector}</code>{step.kind === "assert_text" && <div className="expected-text"><span className="supporting">Expected text (whitespace preserved)</span><pre>{displayProposalText(step.expected)}</pre></div>}</li>;
        })}</ol>
      </div>
      {eligible && <><label className="attestation queue-attestation"><input type="checkbox" checked={reviewed} disabled={action.disabled || confirmed} onChange={(event) => setReviewed(event.target.checked)} /><span>I reviewed this exact diff, supplied base revision and recorded evidence as an inert suggestion. I am not the proposer; acceptance does not apply code or verify a fix.</span></label><div className="form-actions proposal-decisions"><button type="button" className="button button-primary" disabled={action.disabled || !reviewed || confirmed} onClick={() => setConfirm("accepted")}>Accept proposal</button><button type="button" className="button button-danger-outline" disabled={action.disabled || !reviewed || confirmed} onClick={() => setConfirm("rejected")}>Reject proposal</button></div></>}
      {confirmed && <p role="status" className="supporting">Decision confirmed. Waiting for current stored review metadata; no duplicate decision is available.</p>}
    </>}
    {confirm && eligible && reviewed && snapshot && <ConfirmSettingsChange title={confirm === "accepted" ? "Accept this inert proposal?" : "Reject this inert proposal?"} confirmLabel={confirm === "accepted" ? "Confirm proposal acceptance" : "Confirm proposal rejection"} pendingLabel="Recording proposal decision…" intent={confirm === "accepted" ? "primary" : "danger"} pending={action.pending} onCancel={() => setConfirm(undefined)} onConfirm={() => { void decide(); }}><p>Team: <strong>{membership.team.name}</strong></p><code>{proposal.proposalId}</code><code>{proposal.runId}</code><p>Supplied full base revision</p><code>{snapshot.baseCommit}</code><p>{displayProposalText(snapshot.summary)}</p><p>This records an independent {confirm === "accepted" ? "acceptance" : "rejection"} of the exact reviewed snapshot. It does not write files, run commands, create a commit, merge, deploy, approve execution or verify a fix. The stored decision cannot be changed through this interface.</p></ConfirmSettingsChange>}
  </div>;
}
