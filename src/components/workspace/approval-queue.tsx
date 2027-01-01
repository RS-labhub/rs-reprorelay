"use client";

import { participantLabels } from "@/lib/ui/participant-labels";

import { useEffect, useRef, useState } from "react";
import { TextPanel } from "@/components/ui/text-panel";
import { Dropdown } from "@/components/ui/dropdown";
import { can } from "@/lib/domain/permissions";
import { PlanPreview } from "./plan-preview";
import { ConfirmSettingsChange, SettingsFeedback, useSettingsAction } from "./settings-feedback";
import type { ApprovalQueueData, ApprovalQueueEntry, VisibleMembership } from "./types";
import { useRecordNavigation } from "./record-navigation";

export type QueueActions = { approve: (runId: ApprovalQueueEntry["runId"], approveVideo?: true) => Promise<unknown>; cancel: (runId: ApprovalQueueEntry["runId"]) => Promise<unknown> };
const blockMessages: Record<NonNullable<ApprovalQueueEntry["approvalBlock"]>, string> = {
  role: "You can check the run’s progress in Runs.",
  self: "You requested this run. Ask another admin or owner to approve it.",
  target_disabled: "The target is disabled. An admin or owner must enable it in Approved targets before anyone can approve this run.",
  invalid_context: "We couldn’t verify this report, target or plan for your team. Plan details are hidden and approval is blocked.",
  already_approved: "This run is already queued. An admin or owner can cancel it until a worker claims it.",
};

export function ApprovalQueue({ membership, data, actions, onNavigationLockChange }: { membership: VisibleMembership; data: ApprovalQueueData | undefined; actions: QueueActions; onNavigationLockChange: (locked: boolean) => void }) {
  const navigation = useRecordNavigation();
  const action = useSettingsAction(onNavigationLockChange, "Queue records");
  const [filter, setFilter] = useState<"awaiting_approval" | "queued">("awaiting_approval");
  const [localSelected, setLocalSelected] = useState<ApprovalQueueEntry["runId"]>();
  const selected = navigation ? navigation.runId : localSelected;
  const setSelected = (id?: ApprovalQueueEntry["runId"]) => navigation ? navigation.openQueue(id) : setLocalSelected(id);
  const all = data ? [...data.awaiting, ...data.queued] : [];
  const current = all.find((entry) => entry.runId === selected);
  const entries = data ? filter === "awaiting_approval" ? data.awaiting : data.queued : [];
  const hasMore = data && (filter === "awaiting_approval" ? data.hasMoreAwaiting : data.hasMoreQueued);
  const manager = Boolean(data?.canManage && can(membership.role, "run:approve"));
  function back() { if (!action.disabled) { setSelected(undefined); requestAnimationFrame(() => (document.getElementById("workspace-title") ?? document.getElementById("approval-queue"))?.focus()); } }
  if (action.problem?.denied) return <SettingsFeedback action={action} />;
  if (all.some((entry) => entry.teamId !== membership.team._id)) return <ApprovalQueueUnavailable />;
  return <TextPanel id="approval-queue" title="Review requests" focusableHeading description="Check the target, steps and expected results. Only an admin or owner who didn’t request the run can approve it.">
    <div className="settings-toolbar">{!selected ? <div className="field queue-filter"><label htmlFor="queue-status">Queue status</label><Dropdown id="queue-status" value={filter} onValueChange={(value) => { if (!action.disabled) { setFilter(value as typeof filter); setSelected(undefined); } }} options={[{ value: "awaiting_approval", label: "Awaiting approval" }, { value: "queued", label: "Queued" }]} disabled={!data || action.disabled} /></div> : <><p className="supporting">This plan can’t be edited. If the request or your access changes, review it again before approving.</p><button type="button" className="button button-secondary" disabled={action.disabled} onClick={back}>Back to queue</button></>}</div>
    {data && !manager && <p className="settings-permission supporting">You can view plans here. Only admins and owners can approve or cancel runs.</p>}
    <SettingsFeedback action={action} />
    {selected && navigation && data && <div className="form-actions"><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => navigation.openRun(selected)}>Open run</button></div>}
    {!data ? <p role="status" aria-busy="true">Loading pending runs and your current review permissions…</p> : selected ? current ? <QueueReview key={JSON.stringify([current.runId, current.status, current.plan, current.target, current.report, current.canApprove, current.canCancel, current.approvalBlock, current.recordVideo, manager])} entry={current} teamName={membership.team.name} manager={manager} action={action} actions={actions} /> : <div className="settings-empty" role="status"><h3>This run has left the pending queue</h3><p className="supporting">It may have been claimed, cancelled, or completed, or moved outside the displayed window. Previous plan details and decision controls are hidden. No action was repeated.</p></div> : <>
      {entries.length > 0 && <p className="supporting queue-window">Showing {entries.length} {entries.length === 1 ? "run" : "runs"}, oldest first.</p>}
      {hasMore && <p className="supporting queue-window" role="status">Only the oldest 50 runs with this status appear here. To find a newer request, open its report in Reports.</p>}
      {!entries.length ? <div className="settings-empty"><h3>{filter === "awaiting_approval" ? "No runs awaiting approval" : "No queued runs in this view"}</h3><p className="supporting">{filter === "awaiting_approval" ? "Developers can request a reviewed reproduction plan from Reports. Only saved requests appear here." : "Approved runs appear here until claimed or cancelled. This page does not claim or execute them."}</p></div> : <ul className="settings-list" aria-label="Pending queue runs">{entries.map((entry) => <li className="settings-row" key={entry.runId}><div className="settings-row-content"><h3>{entry.report?.title ?? "Report context unavailable"}</h3><p className="supporting">{entry.target?.name ?? "Target context unavailable"}{entry.target && !entry.target.enabled ? " · Disabled target" : ""}</p><details><summary>Run identifier</summary><code className="wrap-identifier">{entry.runId}</code></details><p className="supporting">Requested <time dateTime={new Date(entry.requestedAt).toISOString()}>{new Date(entry.requestedAt).toLocaleString()}</time>{entry.requestedByCurrentUser ? " · Your request" : ""}</p></div><button type="button" className="button button-secondary" disabled={action.disabled} aria-label={`Review run ${entry.runId}`} onClick={() => { if (!action.disabled) setSelected(entry.runId); }}>Review run</button></li>)}</ul>}
    </>}
    <p className="supporting settings-footnote">Approval queues the plan. A paired worker with execution enabled may claim it immediately. Once claimed, the run can’t be cancelled here.</p>
  </TextPanel>;
}

function QueueReview({ entry, teamName, manager, action, actions }: { entry: ApprovalQueueEntry; teamName: string; manager: boolean; action: ReturnType<typeof useSettingsAction>; actions: QueueActions }) {
  const participant = participantLabels([entry.requestedBy, entry.approvedBy]);
  const [reviewed, setReviewed] = useState(false);
  const [videoReviewed, setVideoReviewed] = useState(false);
  const [confirm, setConfirm] = useState<"approve" | "cancel">();
  const title = useRef<HTMLHeadingElement>(null);
  const active = useRef(false);
  useEffect(() => { active.current = true; title.current?.focus(); return () => { active.current = false; }; }, []);
  const approvalAllowed = manager && entry.canApprove && Boolean(entry.plan);
  const cancellationAllowed = manager && entry.canCancel;
  async function decide() {
    if (!confirm || action.disabled) return;
    if (confirm === "approve" && (!approvalAllowed || !reviewed || entry.recordVideo && !videoReviewed)) { setConfirm(undefined); return; }
    if (confirm === "cancel" && !cancellationAllowed) { setConfirm(undefined); return; }
    const decision = confirm;
    await action.perform(() => decision === "approve" ? actions.approve(entry.runId, entry.recordVideo) : actions.cancel(entry.runId), decision === "approve" ? "Run approved and queued. An already paired, opted-in worker may now claim it. This page did not start a browser." : "Run cancelled before claim. This page did not stop or retry an external browser session.");
    if (!active.current) return;
    setConfirm(undefined);
    requestAnimationFrame(() => (document.getElementById("workspace-title") ?? document.getElementById("approval-queue"))?.focus());
  }
  return <section className="queue-review" aria-labelledby="queue-review-heading">
    <h3 id="queue-review-heading" ref={title} tabIndex={-1}>Review run plan</h3>
    <h4>{entry.report?.title ?? "Report context unavailable"}</h4>
    {entry.report && <p className="report-description">{entry.report.description}</p>}
    {entry.verificationSourceRunId && <p className="supporting">Verification of original mismatch <code>{entry.verificationSourceRunId}</code>. This is a new independent approval for the copied actions/assertions and displayed fixed path, not approval inherited from the original run.</p>}
    <dl className="queue-context"><div><dt>Run ID</dt><dd><code>{entry.runId}</code></dd></div><div><dt>Status</dt><dd>{entry.status === "awaiting_approval" ? "Awaiting approval" : "Queued"}</dd></div><div><dt>Requested by</dt><dd>{participant(entry.requestedBy)}{entry.requestedByCurrentUser && <span className="supporting"> · Your request</span>}</dd></div><div><dt>Target</dt><dd>{entry.target ? `${entry.target.name} · ${entry.target.enabled ? "Enabled" : "Disabled"}` : "Unavailable"}</dd></div>{entry.status === "queued" && <div><dt>Approved by</dt><dd>{participant(entry.approvedBy)}</dd></div>}</dl>
    <p className="supporting">Participant numbers apply only to this request and do not indicate current team access.</p>
    {entry.approvalBlock && <p className="supporting queue-block">{blockMessages[entry.approvalBlock]}</p>}
    {entry.plan ? <PlanPreview plan={entry.plan} /> : <p className="supporting">Check the original request in Reports. An admin or owner can still cancel a pending run.</p>}
    {entry.recordVideo && <div className="video-consent"><h4>Private replay video requested</h4><p className="supporting">This exact plan includes video in a fresh signed-out browser, without audio, up to 90 seconds. It stays in quarantine for the uploader and admins or owners, expires after seven days, and needs independent whole-clip review before sharing. Recording requires a separately enabled worker.</p>{approvalAllowed && <label className="attestation"><input type="checkbox" checked={videoReviewed} disabled={action.disabled} onChange={event => setVideoReviewed(event.target.checked)} /><span>I approve this recording choice and confirm the target is safe to record without private data or signed-in content.</span></label>}</div>}
    {approvalAllowed && <label className="attestation queue-attestation" htmlFor="queue-review-attestation"><input id="queue-review-attestation" type="checkbox" checked={reviewed} disabled={action.disabled} onChange={(event) => setReviewed(event.target.checked)} /><span>I reviewed this exact origin, path, ordered actions, and expected assertions. This request is not my own.</span></label>}
    {manager && <div className="form-actions">{entry.status === "awaiting_approval" && <button type="button" className="button button-primary" disabled={action.disabled || !approvalAllowed || !reviewed || Boolean(entry.recordVideo && !videoReviewed)} onClick={() => setConfirm("approve")}>Approve and queue</button>}{cancellationAllowed && <button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={() => setConfirm("cancel")}>Cancel run</button>}</div>}
    {confirm && <ConfirmSettingsChange title={confirm === "approve" ? "Approve this immutable plan?" : "Cancel this pending run?"} confirmLabel={confirm === "approve" ? "Confirm approval" : "Confirm cancellation"} intent={confirm === "approve" ? "primary" : "danger"} pendingLabel={confirm === "approve" ? "Approving run…" : "Cancelling run…"} pending={action.pending} onCancel={() => setConfirm(undefined)} onConfirm={decide}><p>Team: <strong>{teamName}</strong></p><p>{entry.report?.title ?? "Report context unavailable"}</p><code>{entry.runId}</code>{entry.plan && <><code>{entry.plan.origin}</code><code>{entry.plan.path}</code><p>{entry.plan.actions.length} immutable {entry.plan.actions.length === 1 ? "action" : "actions"}. At least one assertion is included.</p></>}<p>{confirm === "approve" ? "Approval queues the stored plan. An already paired, opted-in worker may claim it immediately. This decision does not pair a worker or execute a browser from this page." : "Cancellation succeeds only while the run is awaiting approval or queued. If a worker claims it first, cancellation will fail rather than stop or retry the browser."}</p></ConfirmSettingsChange>}
  </section>;
}

export function ApprovalQueueUnavailable() {
  return <section className="workspace-message" role="alert"><h2>Approval queue unavailable</h2><p>We couldn’t load the queue or confirm your access. Check your connection and reload the workspace. If the queue is still unavailable, ask a team owner to check your access.</p><a className="button button-secondary" href="/app">Reload workspace</a><p className="supporting">Reloading won’t approve, cancel or start a run.</p></section>;
}
