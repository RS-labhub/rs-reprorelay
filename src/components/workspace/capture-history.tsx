"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { buildPlan, type ReproductionPlan } from "@/lib/domain/plan";
import { can } from "@/lib/domain/permissions";
import { runStateLabels, runStates } from "@/lib/domain/run-inspection";
import { ConfirmSettingsChange } from "./settings-feedback";
import { PlanPreview } from "./plan-preview";
import { RecordedTime } from "./run-history";
import { useRecordNavigation } from "./record-navigation";
import type { ReportActionState } from "./reports-section";
import type { ReadState, VisibleMembership } from "./types";

export type CaptureHistoryData = FunctionReturnType<typeof api.captures.history>;
export type CaptureContent = FunctionReturnType<typeof api.captures.read>;
type Entry = CaptureHistoryData["entries"][number];
export type CaptureHistoryActions = {
  read: (captureId: Id<"captures">) => Promise<CaptureContent>;
  share: (captureId: Id<"captures">, plan: ReproductionPlan) => Promise<unknown>;
  remove: (captureId: Id<"captures">) => Promise<unknown>;
  request: (captureId: Id<"captures">, plan: ReproductionPlan) => Promise<Id<"runs">>;
};
type Props = { membership: VisibleMembership; reportId: Id<"reports">; state: ReadState<CaptureHistoryData>; action: ReportActionState; actions: CaptureHistoryActions };

export function CaptureHistoryUnavailable() {
  return <p role="alert" className="supporting">Session history or your access could not be confirmed. Previous steps are hidden. Check your connection and sign-in, then reload the workspace.</p>;
}

export function CaptureHistory({ membership, reportId, state, action, actions }: Props) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const invalid = state.kind === "ready" && (state.data.teamId !== membership.team._id || state.data.reportId !== reportId || state.data.entries.length > 20 || new Set(state.data.entries.map(entry => entry.captureId)).size !== state.data.entries.length || state.data.entries.some(entry => entry.reportId !== reportId || entry.format !== "reporter_steps" || !["quarantined", "shared", "deleted"].includes(entry.state) || !Number.isSafeInteger(entry.expiresAt) || !Number.isSafeInteger(entry.createdAt) || entry.linkedRuns.length > 10 || entry.linkedRuns.some(run => !runStates.includes(run.status))));
  return <section className="report-subsection capture-history" aria-labelledby="session-history-heading">
    <div className="section-heading"><h3 id="session-history-heading" tabIndex={-1}>Session history</h3><p>Saved reporter steps for this report. Open a session to review its actions. This format contains no video.</p></div>
    {action.problem?.blocked ? <p role="status" className="supporting">Session steps and review drafts are hidden because the last request was not confirmed. Reload to inspect the current records before another action. No request was repeated.</p> : invalid || state.kind === "error" ? <CaptureHistoryUnavailable /> : state.kind === "loading" ? <p role="status" aria-busy="true">Checking session history and current access...</p> : <HistoryWorkspace key={`${membership.team._id}:${membership.role}:${reportId}`} membership={membership} data={state.data} now={now} action={action} actions={actions} />}
  </section>;
}

function HistoryWorkspace({ membership, data, now, action, actions }: { membership: VisibleMembership; data: CaptureHistoryData; now: number; action: ReportActionState; actions: CaptureHistoryActions }) {
  const [selected, setSelected] = useState<Id<"captures">>();
  const entry = data.entries.find(record => record.captureId === selected);
  function select(id?: Id<"captures">) {
    if (action.disabled) return;
    setSelected(id);
    requestAnimationFrame(() => document.getElementById(id ? "session-record-heading" : "session-history-heading")?.focus());
  }
  return <>
    <div className="settings-toolbar"><p className="supporting">Private until independently shared. Attachments expire seven days after saving.</p>{selected && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => select()}>Back to sessions</button>}</div>
    {selected ? entry ? <SessionRecord key={JSON.stringify(entry)} membership={membership} entry={entry} now={now} action={action} actions={actions} /> : <p role="status">This session is missing, unshared or no longer available to you. Its previous steps are hidden. Return to sessions to check current access.</p> : <>
      {data.hasMore && <p role="status" className="supporting queue-window">Only the newest 20 attachments for this report were considered. Older records are outside this window.</p>}
      {data.omittedEntries && <p role="status" className="supporting queue-window">Some attachment relationships could not be confirmed and are hidden.</p>}
      {!data.entries.length ? <div className="settings-empty"><h4>No sessions available to you</h4><p className="supporting">An uploader who is still a developer, admin or owner and current admins/owners can inspect private attachments. Other members see a session only after a different admin or owner reviews and shares it.</p></div> : <ul className="settings-list" aria-label="Saved sessions">{data.entries.map(record => <li key={record.captureId} className="settings-row"><div className="settings-row-content"><h4>Reporter steps</h4><p className="supporting">{record.state === "deleted" ? record.deletionReason === "expired" ? "Expired attachment" : "Deleted attachment" : now >= record.expiresAt ? "Expired attachment" : record.state === "shared" ? "Reviewed and shared with this team" : "Private, awaiting independent sharing review"}</p><p className="supporting">Saved <RecordedTime value={record.createdAt} /></p></div><button type="button" className="button button-secondary" disabled={action.disabled} aria-label={`Inspect session ${record.captureId}`} onClick={() => select(record.captureId)}>Inspect session</button></li>)}</ul>}
    </>}
  </>;
}

function SessionRecord({ membership, entry, now, action, actions }: { membership: VisibleMembership; entry: Entry; now: number; action: ReportActionState; actions: CaptureHistoryActions }) {
  const navigation = useRecordNavigation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const expired = now >= entry.expiresAt;
  const deletable = entry.canDelete && can(membership.role, "report:write");
  return <div className="session-record">
    <h4 id="session-record-heading" ref={heading} tabIndex={-1}>Session details</h4>
    <details><summary>Attachment identifier</summary><code className="wrap-identifier">{entry.captureId}</code></details>
    <p className="supporting">Access deadline <RecordedTime value={entry.expiresAt} />. The server checks access and expiry again when you load steps or share them.</p>
    {entry.state === "deleted" ? <p role="status">{entry.deletionReason === "expired" ? "This attachment expired." : "This attachment was deleted."} Its saved steps were removed. Only lifecycle history remains.</p> : expired ? <p role="status">This session has reached its access deadline on this device. Previous steps and review drafts are cleared.</p> : entry.canRead ? <SessionSteps membership={membership} entry={entry} action={action} actions={actions} /> : <p role="status">These steps are unavailable or have not been shared with your current membership. Previous content is hidden.</p>}
    <div className="session-links"><h4>Resulting run requests</h4><p className="supporting">A request waits for separate independent run approval. Saved run plans remain after attachment deletion or expiry.</p>{entry.hasMoreRuns && <p className="supporting">Only the newest ten linked requests are shown. Open Runs for other requests.</p>}{entry.omittedRuns && <p role="status" className="supporting">Some run relationships could not be confirmed and are hidden.</p>}{!entry.linkedRuns.length ? <p className="supporting">No linked run request is available in this window.</p> : <ul className="settings-list" aria-label="Session run requests">{entry.linkedRuns.map(run => <li key={run.runId} className="settings-row"><div className="settings-row-content"><p>{runStateLabels[run.status]}</p><code>{run.runId}</code></div>{navigation && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => navigation.openRun(run.runId)}>Open run</button>}</li>)}</ul>}</div>
    {deletable && <div className="form-actions"><button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={() => setConfirmDelete(true)}>Delete session attachment</button></div>}
    {confirmDelete && deletable && <ConfirmSettingsChange title="Delete this session attachment?" confirmLabel="Confirm session deletion" pendingLabel="Deleting attachment..." pending={action.pending} onCancel={() => setConfirmDelete(false)} onConfirm={() => { if (!action.disabled) void action.perform(() => actions.remove(entry.captureId), "Session attachment deleted. Lifecycle history and any existing run plans remain."); }}><p>Team: <strong>{membership.team.name}</strong></p><code className="wrap-identifier">{entry.captureId}</code><p>This removes the saved steps for the team. The attachment cannot be restored through the app. Your report, existing run snapshots, audit history and separate copies remain. Deletion does not stop a browser.</p></ConfirmSettingsChange>}
  </div>;
}

function SessionSteps({ membership, entry, action, actions }: { membership: VisibleMembership; entry: Entry; action: ReportActionState; actions: CaptureHistoryActions }) {
  const [content, setContent] = useState<CaptureContent>();
  const [reviewed, setReviewed] = useState(false);
  const [confirm, setConfirm] = useState<"share" | "request">();
  const [requested, setRequested] = useState(false);
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function load() {
    if (action.disabled || content) return;
    let received: CaptureContent | undefined;
    const ok = await action.perform(async () => {
      const result = await actions.read(entry.captureId);
      if (result.teamId !== membership.team._id || result.reportId !== entry.reportId || result.captureId !== entry.captureId || result.format !== "reporter_steps" || result.state !== entry.state || result.expiresAt !== entry.expiresAt || result.expiresAt <= Date.now()) throw new Error("UNCONFIRMED_SESSION");
      const plan = buildPlan(result.plan);
      if (plan.origin !== entry.origin) throw new Error("UNCONFIRMED_SESSION");
      received = { ...result, plan };
    }, "Private steps loaded. Your access was checked and this read was recorded.");
    if (ok && active.current && received && received.expiresAt > Date.now()) {
      setContent(received);
      requestAnimationFrame(() => document.getElementById("session-steps-heading")?.focus());
    }
  }
  function close() { setContent(undefined); setReviewed(false); setConfirm(undefined); requestAnimationFrame(() => document.getElementById("session-load-steps")?.focus()); }
  const reviewAllowed = entry.canReview && can(membership.role, "evidence:review");
  const requestAllowed = entry.canRequest && entry.state === "shared" && can(membership.role, "report:write");
  if (!content) return <button id="session-load-steps" type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { void load(); }}>{action.pending ? "Loading private steps..." : "Load private steps"}</button>;
  return <div className="session-steps">
    <div className="settings-toolbar"><h4 id="session-steps-heading" tabIndex={-1}>Saved step review</h4><button type="button" className="button button-secondary" disabled={action.disabled} onClick={close}>Close steps</button></div>
    <p className="supporting">{entry.state === "shared" ? "Shared with current members of this team." : "Private quarantine. A different current admin or owner must inspect and share these steps."} Expected text was authored by the reporter and is not an observed result. No video was recorded.</p>
    <PlanPreview plan={content.plan} />
    {reviewAllowed && <><label className="attestation queue-attestation"><input type="checkbox" checked={reviewed} disabled={action.disabled} onChange={event => setReviewed(event.target.checked)} /><span>I inspected every saved step, selector and expected text for sensitive data. I am not the uploader and authorize sharing this exact plan with current members of {membership.team.name}.</span></label><div className="form-actions"><button type="button" className="button button-primary" disabled={!reviewed || action.disabled} onClick={() => setConfirm("share")}>Review session sharing</button></div></>}
    {requestAllowed && <div className="form-actions"><button type="button" className="button button-primary" disabled={action.disabled || requested} onClick={() => setConfirm("request")}>Review run request</button></div>}
    {confirm === "share" && reviewAllowed && reviewed && <ConfirmSettingsChange title="Share these steps with the team?" confirmLabel="Confirm session sharing" intent="primary" pendingLabel="Sharing reviewed steps..." pending={action.pending} onCancel={() => setConfirm(undefined)} onConfirm={() => { if (!action.disabled) void action.perform(() => actions.share(entry.captureId, content.plan), "Independently reviewed steps shared with this team. The original expiry is unchanged. No run was requested."); }}><p>Team: <strong>{membership.team.name}</strong></p><p>Current team members will be able to load this exact plan until its original deadline. Review is manual; the app does not detect all sensitive information. Sharing creates no public link and does not approve or start a run.</p><PlanPreview plan={content.plan} /></ConfirmSettingsChange>}
    {confirm === "request" && requestAllowed && <ConfirmSettingsChange title="Request this captured plan?" confirmLabel="Request independent approval" intent="primary" pendingLabel="Requesting approval..." pending={action.pending} onCancel={() => setConfirm(undefined)} onConfirm={() => {
      if (action.disabled) return;
      void action.perform(() => actions.request(entry.captureId, content.plan), "Run requested for separate independent approval. No browser was started.").then(ok => { if (ok && active.current) { setRequested(true); setConfirm(undefined); } });
    }}><p>Team: <strong>{membership.team.name}</strong></p><p>This saves an immutable copy of these steps as a new run request. A different admin or owner must approve it through the normal queue. The copied run plan remains after the session attachment expires or is deleted.</p><p>Execution has not started. An independently approved request still needs a separately enabled worker. No replay video is requested.</p><PlanPreview plan={content.plan} /></ConfirmSettingsChange>}
  </div>;
}
