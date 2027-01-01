"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { buildReviewedCapturePlan, validateReporterCapture, type ReporterCapture } from "@/lib/domain/reporter-capture";
import { safePath, type ReproductionPlan } from "@/lib/domain/plan";
import { CaptureConnection } from "@/lib/capture/connection";
import { CAPTURE_LIFETIME_MS, type CaptureState } from "@/lib/capture/protocol";
import { ConfirmSettingsChange } from "./settings-feedback";
import { PlanPreview } from "./plan-preview";
import type { ReportActionState } from "./reports-section";

export type CaptureContext = FunctionReturnType<typeof api.captures.context>;
export type CaptureSave = Omit<FunctionArgs<typeof api.captures.save>, "teamId" | "reportId">;
export type CaptureReceipt = FunctionReturnType<typeof api.captures.save>;
type ReviewRow = { id: number; kind: "captured_click"; index: number } | { id: number; kind: "assert_text"; testId: string; expected: string };
type Review = { reviewedForSensitiveData: true; steps: Array<{ kind: "captured_click"; index: number } | { kind: "assert_text"; selector: string; expected: string }> };
export type CaptureScreenProps = {
  teamId: Id<"teams">; reportId: Id<"reports">; reportTitle: string; context: CaptureContext | undefined; action: ReportActionState; onBack: () => void;
  save: (input: CaptureSave) => Promise<CaptureReceipt>;
  configure: (targetId: Id<"targets">, enabled: boolean) => Promise<unknown>;
  remove: (captureId: Id<"captures">) => Promise<unknown>;
};

export function CaptureScreen(props: CaptureScreenProps) {
  if (!props.context) return <section className="report-subsection"><h3>Record a session</h3><p role="status">Checking current capture permissions…</p><button type="button" className="button button-secondary" disabled={props.action.disabled} onClick={props.onBack}>Back to report</button></section>;
  if (props.context.teamId !== props.teamId || props.context.reportId !== props.reportId) return <p role="alert">Session capture is unavailable for this report. Return to your report and reload.</p>;
  const key = [props.context.teamId, props.context.reportId, props.context.targetId, props.context.origin, props.context.canCapture, props.context.canConfigure].join(":");
  return <CaptureTask key={key} {...props} context={props.context} />;
}

function CaptureTask({ context, reportTitle, action, onBack, save, configure, remove }: CaptureScreenProps & { context: CaptureContext }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const connection = useRef<CaptureConnection | undefined>(undefined);
  const active = useRef(true);
  const revision = useRef(0);
  const nextRow = useRef(20);
  const [path, setPath] = useState("/");
  const [consented, setConsented] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [state, setState] = useState<CaptureState["status"] | "setup" | "connecting" | "saved">("setup");
  const [notice, setNotice] = useState("");
  const [warning, setWarning] = useState(false);
  const [deadline, setDeadline] = useState<number>();
  const [capture, setCapture] = useState<ReporterCapture>();
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [attested, setAttested] = useState(false);
  const [prepared, setPrepared] = useState<{ plan: ReproductionPlan; review: Review; requestId: string }>();
  const [saved, setSaved] = useState<CaptureReceipt>();
  const [deleting, setDeleting] = useState(false);
  const capturing = ["connecting", "awaiting_consent", "recording", "paused"].includes(state);
  useEffect(() => { active.current = true; heading.current?.focus(); return () => { active.current = false; connection.current?.dispose(); }; }, []);
  useEffect(() => { if (capture) document.getElementById("capture-review-heading")?.focus(); }, [capture]);
  useEffect(() => { if (prepared) document.getElementById("capture-preview-heading")?.focus(); }, [prepared]);
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => {
      if (Date.now() < deadline) return;
      connection.current?.dispose();
      revision.current++;
      setCapture(undefined); setRows([]); setPrepared(undefined); setAttested(false); setConsented(false); setDeadline(undefined); setState("setup");
      setNotice("The ten-minute capture window ended. Unsaved steps were discarded. Start a new session or use manual entry.");
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  function discard() {
    revision.current++;
    connection.current?.dispose(); setCapture(undefined); setRows([]); setPrepared(undefined); setAttested(false);
    setConsented(false); setDeadline(undefined); setState("setup"); setNotice("Unsaved capture discarded. Your saved report is unchanged.");
  }
  function openTarget() {
    if (action.disabled || !context.canCapture || !consented) return;
    try { safePath(path); if (path.trim() !== path) throw new Error(); }
    catch { setNotice("Use a relative path without query strings, fragments or encoded characters."); return; }
    const popup = window.open(new URL(path, context.origin).href, "_blank");
    if (!popup) { setNotice("The target tab could not open. Allow this explicit popup, then choose Open approved target again."); return; }
    setState("connecting"); setNotice(""); setDeadline(Date.now() + CAPTURE_LIFETIME_MS);
    connection.current = new CaptureConnection(popup, context.origin, path, (snapshot) => {
      if (!active.current) return;
      setState(snapshot.status); setWarning(snapshot.warning);
      if (snapshot.status === "stopped") {
        if (!snapshot.clicks.length) { discard(); setNotice("No supported clicks were captured. Start again or use the manual plan editor."); return; }
        try {
          const result = validateReporterCapture({ version: 1, kind: "reporter_steps", origin: context.origin, path, clicks: snapshot.clicks }, { origin: context.origin, path });
          setCapture(result); setRows(result.clicks.map((_, index) => ({ id: index, kind: "captured_click", index })));
          setNotice(snapshot.reason === "limit" ? "The eleven-click limit was reached. Review these steps before saving." : "Recording stopped. Remove unwanted clicks and add an expected outcome.");
        } catch { discard(); setNotice("The captured steps could not be validated. Your report is unchanged."); }
      } else if (snapshot.status === "interrupted" || snapshot.status === "discarded") {
        discard(); setNotice("Capture was interrupted or discarded. Unsaved steps were cleared. Start again or use manual entry.");
      }
    }, (reason) => {
      if (!active.current) return;
      discard();
      setNotice(reason === "expired" ? "The capture window expired. Start again or use manual entry." : "The recorder connection could not be maintained. Unsaved steps were discarded. Check the installed script and browser isolation settings, or use manual entry.");
    });
  }
  function edit(next: ReviewRow[]) { if (action.disabled) return; setRows(next); setPrepared(undefined); setAttested(false); setNotice(""); }
  function addExpectation(after: number) {
    const next = [...rows];
    next.splice(after + 1, 0, { id: nextRow.current++, kind: "assert_text", testId: "", expected: "" });
    edit(next);
    requestAnimationFrame(() => document.getElementById("capture-check-" + next[after + 1].id)?.focus());
  }
  function preview() {
    if (!capture || !attested || action.disabled) return;
    const review: Review = { reviewedForSensitiveData: true, steps: rows.map((row) => row.kind === "captured_click" ? { kind: "captured_click", index: row.index } : { kind: "assert_text", selector: '[data-testid="' + row.testId + '"]', expected: row.expected }) };
    try {
      const plan = buildReviewedCapturePlan(capture, { origin: context.origin, path }, review);
      setPrepared({ plan, review, requestId: crypto.randomUUID() }); setNotice("Preview prepared. Nothing has been saved or shared.");
    } catch { setPrepared(undefined); setNotice("Add at least one expected outcome. Use valid test IDs, nonempty expected text and no more than twelve total actions."); }
  }
  async function attach() {
    if (!capture || !prepared || action.disabled || !deadline || Date.now() >= deadline) return;
    let receipt: CaptureReceipt | undefined;
    const attemptRevision = revision.current;
    const confirmed = await action.perform(async () => {
      const result = await save({ reviewedPlan: prepared.plan, reviewedForSensitiveData: true, requestId: prepared.requestId, consentedToCapture: true });
      if (result.teamId !== context.teamId || result.reportId !== context.reportId || result.state !== "quarantined" || !Number.isFinite(result.expiresAt) || result.expiresAt <= Date.now()) throw new Error("UNCONFIRMED_CAPTURE");
      receipt = result;
    }, "Private capture saved. Your report and run requests are unchanged.");
    if (!active.current || !confirmed || !receipt || revision.current !== attemptRevision || Date.now() >= deadline) return;
    setSaved(receipt); setCapture(undefined); setRows([]); setPrepared(undefined); setAttested(false); setDeadline(undefined); setState("saved"); setNotice("");
  }
  const workspaceOrigin = typeof window === "undefined" ? "" : window.location.origin;
  return <section className="capture-screen" aria-labelledby="capture-heading">
    <div className="settings-toolbar"><div className="section-heading"><h3 id="capture-heading" ref={heading} tabIndex={-1}>Record a session</h3><p>{reportTitle}</p></div><button type="button" className="button button-secondary" disabled={action.disabled} onClick={onBack}>Back to report</button></div>
    <p className="supporting">Click-only capture on <code className="wrap-identifier">{context.origin}</code>. Leaving this screen discards unsaved steps. Manual plans remain available in your report.</p>
    <p className="capture-announcement supporting" role="status">{notice}</p>
    {!context.canCapture ? <div className="settings-empty"><h4>Capture is not enabled for this app</h4><p className="supporting">{context.canConfigure ? "Install the recorder on an authorized test page, then explicitly enable capture below." : "Ask an admin or owner to install and enable the recorder. You can still enter a plan manually."}</p></div> : state === "setup" ? <div className="capture-setup">
      <p className="supporting">Collect up to eleven supported clicks in ten minutes. No typed values, page text, images, audio or video are collected. Private fields and marked private regions are excluded. You will consent again in the target tab before collection begins.</p>
      <div className="field"><label htmlFor="capture-path">Starting path</label><input id="capture-path" value={path} maxLength={300} autoComplete="off" spellCheck={false} disabled={action.disabled} onChange={(event) => { setPath(event.target.value); setConsented(false); }} /><p className="supporting">Start with /. No query strings or fragments.</p></div>
      <label className="attestation"><input type="checkbox" checked={consented} disabled={action.disabled} onChange={(event) => setConsented(event.target.checked)} />I consent to click-only capture on this approved test app. A saved attachment is reserved for me and current admins and owners.</label>
      <div className="form-actions"><button type="button" className="button button-primary" disabled={action.disabled || !consented} onClick={openTarget}>Open approved target</button></div>
    </div> : capturing ? <div className="capture-status" role="status" aria-live="polite">
      <h4>{state === "connecting" ? "Connecting to recorder" : state === "awaiting_consent" ? "Waiting for consent in the target tab" : state === "paused" ? "Paused" : "Recording supported clicks"}</h4>
      <p className="supporting">{state === "awaiting_consent" ? "Review the recorder in the target tab, check consent and choose Start recording. Nothing is collected before that." : "Only supported clicks are collected while Recording. Stop before reviewing. An interruption discards this unsaved session."}</p>
      <div className="form-actions">{["recording", "paused"].includes(state) && <><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => connection.current?.send(state === "paused" ? "resume" : "pause")}>{state === "paused" ? "Resume recording" : "Pause recording"}</button><button type="button" className="button button-primary" disabled={action.disabled} onClick={() => connection.current?.send("stop")}>Stop and review</button></>}<button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={discard}>Discard capture</button></div>
    </div> : capture ? <section className="capture-review" aria-labelledby="capture-review-heading">
      <div className="section-heading"><h4 id="capture-review-heading" tabIndex={-1}>Review captured steps</h4><p>Remove unwanted clicks and add expected outcomes. Expectations are written by you, never copied from the page. Any edit invalidates the preview.</p></div>
      {warning && <p className="notice supporting">Some unsupported interactions were omitted. Inspect this sequence for gaps before saving.</p>}
      <ol className="plan-editor-steps" aria-label="Captured plan actions">{rows.map((row, index) => <li className="plan-editor-step" key={row.id}>
        <div className="plan-step-toolbar"><h4>{row.kind === "captured_click" ? "Captured click" : "Expected outcome"} {index + 1}</h4><button type="button" className="button button-danger-outline button-compact" disabled={action.disabled} onClick={() => edit(rows.filter((entry) => entry.id !== row.id))} aria-label={"Remove captured action " + (index + 1)}>Remove</button></div>
        {row.kind === "captured_click" ? <code className="wrap-identifier">{capture.clicks[row.index].selector}</code> : <><div className="field"><label htmlFor={"capture-check-" + row.id}>Test ID for expected outcome {index + 1}</label><input id={"capture-check-" + row.id} value={row.testId} maxLength={64} disabled={action.disabled} autoComplete="off" spellCheck={false} onChange={(event) => edit(rows.map((entry) => entry.id === row.id ? { ...row, testId: event.target.value } : entry))} /></div><div className="field"><label htmlFor={"capture-expected-" + row.id}>Expected text for outcome {index + 1}</label><textarea id={"capture-expected-" + row.id} value={row.expected} maxLength={300} rows={2} disabled={action.disabled} onChange={(event) => edit(rows.map((entry) => entry.id === row.id ? { ...row, expected: event.target.value } : entry))} /></div></>}
        <div className="form-actions"><button type="button" className="button button-secondary button-compact" disabled={action.disabled || rows.length >= 12} onClick={() => addExpectation(index)}>Add expectation after action {index + 1}</button></div>
      </li>)}</ol>
      {!rows.length && <p className="supporting">All captured clicks were removed. Add a manually authored expectation or discard this capture.</p>}
      <div className="form-actions"><button type="button" className="button button-secondary" disabled={action.disabled || rows.length >= 12} onClick={() => addExpectation(rows.length - 1)}>Add expected outcome</button><button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={discard}>Discard capture</button></div>
      <label className="attestation"><input type="checkbox" checked={attested} disabled={action.disabled} onChange={(event) => { setAttested(event.target.checked); setPrepared(undefined); }} />I reviewed these selectors and expectations, removed sensitive details and understand that saving creates a private attachment with seven-day retention.</label>
      <p className="supporting">This saves a quarantined attachment. Return to your report&apos;s Session history to load the saved steps or request independent sharing review. Replay still requires a separate independent approval. Your saved report will not be overwritten.</p>
      <div className="form-actions"><button type="button" className={"button button-" + (prepared ? "secondary" : "primary")} disabled={action.disabled || !attested} onClick={preview}>Preview reviewed capture</button></div>
      {prepared && <section className="report-subsection" aria-labelledby="capture-preview-heading"><h4 id="capture-preview-heading" tabIndex={-1}>Exact private capture preview</h4><PlanPreview plan={prepared.plan} /><p className="supporting">Saving this attachment does not share it, request a run or start a browser replay.</p><button type="button" className="button button-primary" disabled={action.disabled} onClick={attach}>{action.pending ? "Saving private capture…" : "Save private capture"}</button></section>}
    </section> : state === "saved" && saved ? <section className="capture-saved"><h4>Private capture saved</h4><p className="supporting">This capture was saved to private quarantine. Return to your report&apos;s Session history for its current steps, sharing and deletion status. Sharing and replay require separate actions. Your report and existing runs were unchanged by saving.</p><p className="supporting">Expires <time dateTime={new Date(saved.expiresAt).toISOString()}>{new Date(saved.expiresAt).toLocaleString()}</time>. Deletion keeps a minimal lifecycle record.</p><button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={() => setDeleting(true)}>Delete private capture</button></section> : null}
    {!capturing && !capture && state !== "saved" && context.canConfigure && <details className="capture-installation"><summary>Target recorder setup</summary><p className="supporting">An authorized target operator must install this script on the approved test app. Configure the exact workspace origin, use nonsensitive data-testid hooks and mark private regions with data-reprorelay-private. This app does not install or deploy it for you.</p><pre><code>{'<script src="' + workspaceOrigin + '/reprorelay-recorder-v1.js" data-workspace-origin="' + workspaceOrigin + '" defer></script>'}</code></pre><label className="attestation"><input type="checkbox" checked={installed} disabled={action.disabled} onChange={(event) => setInstalled(event.target.checked)} />The recorder is installed on an authorized test page and this team has permission to capture supported clicks.</label><button type="button" className="button button-secondary" disabled={action.disabled || (!context.canCapture && !installed)} onClick={() => action.perform(() => configure(context.targetId, !context.canCapture), context.canCapture ? "Capture disabled for this app." : "Capture enabled for this app.")}>{context.canCapture ? "Disable target capture" : "Enable target capture"}</button></details>}
    {!capturing && !capture && context.receipts.length > 0 && <section className="report-subsection" aria-labelledby="capture-receipts-heading"><h4 id="capture-receipts-heading">Private save receipts</h4><p className="supporting">Up to twenty receipts you can inspect. Use these after reloading to check an unconfirmed save. Return to your report&apos;s Session history to inspect steps and sharing.</p><ul className="settings-list">{context.receipts.map((receipt) => <li className="settings-row" key={receipt.captureId}><div className="settings-row-content"><p>{receipt.state === "deleted" ? "Deleted capture" : receipt.state === "shared" ? "Shared reviewed capture" : "Quarantined capture"}</p><p className="supporting">Saved <time dateTime={new Date(receipt.createdAt).toISOString()}>{new Date(receipt.createdAt).toLocaleString()}</time></p><details><summary>Capture identifier</summary><code className="wrap-identifier">{receipt.captureId}</code></details></div>{receipt.canDelete && <button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={() => { setSaved({ captureId: receipt.captureId, teamId: context.teamId, reportId: context.reportId, expiresAt: receipt.expiresAt, state: "quarantined" }); setDeleting(true); }}>Delete saved capture</button>}</li>)}</ul></section>}
    {deleting && saved && <ConfirmSettingsChange title="Delete this private capture?" confirmLabel="Delete private capture" pending={action.pending} onCancel={() => setDeleting(false)} onConfirm={async () => {
      const done = await action.perform(() => remove(saved.captureId), "Private capture deleted. Your report and run history are unchanged.");
      if (active.current && done) { setDeleting(false); setSaved(undefined); setState("setup"); setConsented(false); }
    }}><p>The reviewed steps will be removed. A minimal lifecycle record remains. Your saved report and any existing run plans are unchanged. Separate copies and backups are not erased.</p></ConfirmSettingsChange>}
  </section>;
}
