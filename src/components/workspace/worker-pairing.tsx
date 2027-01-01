"use client";

import { useEffect, useRef, useState } from "react";
import { Dropdown } from "@/components/ui/dropdown";
import { TextPanel } from "@/components/ui/text-panel";
import { can } from "@/lib/domain/permissions";
import { WorkerError, workerIdSchema } from "@/lib/domain/worker";
import type { PairingContext } from "@/lib/domain/worker-pairing";
import { approvePairing, readPairing, revokePairing } from "@/lib/ui/worker-pairing-client";
import { ConfirmSettingsChange } from "./settings-feedback";
import type { VisibleMembership } from "./types";

const problems: Record<string, string> = {
  DISABLED: "Local worker broker is disabled. It requires explicit opt-in and a single loopback-bound production-mode server, not next dev or a hosted instance.",
  INVALID_REQUEST: "This pairing request is invalid. Open the exact link printed by your local CLI. Never paste a token or credential here.",
  PAIRING_UNAVAILABLE: "This request has expired or closed. It may have been cancelled, revoked, completed, or lost on server restart. No new pairing was created.",
  FORBIDDEN: "Access could not be confirmed for this session. Pairing details are hidden. Only the approving browser session can manage granted access.",
  UNAUTHENTICATED: "Your session needs attention. Pairing details are hidden. Sign in again before checking this request.",
  REAUTH_REQUIRED: "Your verified session has too little time remaining. Reauthenticate and begin a new pairing from your own CLI; this request was not retried.",
  INVALID_STATE: "The request changed state. Check pairing status before making another decision. No automatic retry was made.",
  RATE_LIMITED: "The local broker has reached its bounded request limit. Inspect existing requests before creating another pairing.",
  BACKEND_UNAVAILABLE: "Pairing details could not be loaded. Check your sign-in and local worker connection, then check this request again. No automatic retry was made.",
  RECONCILE_REQUIRED: "The change was not confirmed and may have taken effect. Check pairing status before deciding what to do next. Do not repeat the approval.",
};

export function WorkerPairing(props: { memberships: VisibleMembership[]; initialRequestId?: string; onNavigationLockChange: (locked: boolean) => void }) {
  // Membership revisions discard local selection, attestation, dialogs and in-flight response handlers.
  const scope = props.memberships.map(({ team, role }) => `${team._id}:${role}`).sort().join("|");
  return <PairingTask key={scope} {...props} />;
}

function PairingTask({ memberships, initialRequestId = "", onNavigationLockChange }: Parameters<typeof WorkerPairing>[0]) {
  const [requestId, setRequestId] = useState(initialRequestId);
  const [data, setData] = useState<PairingContext>();
  const [teamId, setTeamId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<"read" | "approve" | "revoke" | null>(null);
  const [problem, setProblem] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [now, setNow] = useState(Date.now);
  const active = useRef(false);
  const inflight = useRef(false);
  const initialized = useRef(false);
  const locked = busy === "approve" || busy === "revoke" || uncertain;
  const current = (id: string) => memberships.find(({ team }) => team._id === id);
  const eligible = data?.teams.filter((team) => can(team.role, "run:execute") && current(team.id)?.role === team.role) ?? [];
  const selected = eligible.find((team) => team.id === teamId);
  const expired = Boolean(data && now !== null && Math.min(data.expiresAt, data.accessExpiresAt ?? Infinity) <= now);
  const pending = data?.state === "pending" && !expired;
  const granted = data && ["approved", "redeemed"].includes(data.state);

  useEffect(() => {
    active.current = true;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => { active.current = false; window.clearInterval(timer); onNavigationLockChange(false); };
  }, [onNavigationLockChange]);
  useEffect(() => { onNavigationLockChange(locked); }, [locked, onNavigationLockChange]);
  useEffect(() => {
    if (!locked) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);

  function fail(error: unknown, write: boolean) {
    const code = error instanceof WorkerError ? error.code : write ? "RECONCILE_REQUIRED" : "BACKEND_UNAVAILABLE";
    setData(undefined);
    setProblem(code);
    if (write) setUncertain(true);
    // A missing pair has no surviving local grant; other read failures prove nothing about a write.
    if (!write && code === "PAIRING_UNAVAILABLE") setUncertain(false);
  }

  async function load(id: string) {
    if (inflight.current) return;
    setConfirmed(false); setTeamId(""); setConfirmRevoke(false); setProblem("");
    if (!workerIdSchema.safeParse(id).success) { setProblem("INVALID_REQUEST"); return; }
    inflight.current = true; setBusy("read"); setData(undefined);
    try {
      const context = await readPairing(id);
      if (!active.current) return;
      setData(context); setUncertain(false);
    } catch (error) { if (active.current) fail(error, false); }
    finally { if (active.current) { inflight.current = false; setBusy(null); } }
  }

  useEffect(() => {
    if (initialized.current || !initialRequestId) return;
    initialized.current = true;
    void load(initialRequestId);
    // Only the initial public request ID triggers a read. Never approve or create on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRequestId]);

  async function change(action: "approve" | "revoke") {
    if (inflight.current || !data || expired) return;
    if (action === "approve" && (!pending || !confirmed || !selected)) return;
    const snapshot = data;
    inflight.current = true; setBusy(action); setProblem("");
    onNavigationLockChange(true);
    try {
      if (action === "approve") {
        await approvePairing({ requestId: snapshot.requestId, comparison: snapshot.comparison, teamId: selected!.id });
        if (!active.current) return;
        const context = await readPairing(snapshot.requestId);
        if (!["approved", "redeemed"].includes(context.state) || context.teamId !== selected!.id || context.runId !== snapshot.runId || context.dispatch?.maxRuns !== snapshot.dispatch?.maxRuns) throw new WorkerError("RECONCILE_REQUIRED");
        if (active.current) { setData(context); setConfirmed(false); setUncertain(false); }
      } else {
        await revokePairing(snapshot.requestId);
        if (active.current) { setData(undefined); setRevoked(true); setUncertain(false); }
      }
    } catch (error) { if (active.current) fail(error, true); }
    finally { if (active.current) { inflight.current = false; setBusy(null); setConfirmRevoke(false); } }
  }

  return <TextPanel id="worker-pairing-heading" title="Pair a local worker" description="Connect only a CLI you started on this machine. Pairing grants local access; it is not independent run approval." className="worker-pairing-panel">
    {!data && !revoked && <form className="pairing-request-form" onSubmit={(event) => { event.preventDefault(); void load(requestId); }}>
      <div className="field"><label htmlFor="pairing-request-id">Pairing request ID</label><input id="pairing-request-id" value={requestId} maxLength={22} autoComplete="off" spellCheck={false} disabled={Boolean(busy) || uncertain} aria-describedby="pairing-request-hint" aria-invalid={problem === "INVALID_REQUEST" || undefined} onChange={(event) => { setRequestId(event.target.value); setProblem(""); }} /><p id="pairing-request-hint" className="supporting">Use the public request ID in your CLI link, not a token. Loading context does not grant access.</p></div>
      <button className="button button-secondary" disabled={Boolean(busy)} type="submit">{busy === "read" ? "Checking pairing…" : uncertain ? "Check pairing status" : "Load pairing request"}</button>
    </form>}
    {busy && <p role="status" className="supporting pairing-status">{busy === "read" ? "Reading current pairing context…" : busy === "approve" ? "Waiting for pairing approval confirmation. Do not repeat this action." : "Waiting for revocation confirmation…"}</p>}
    {problem && <div role="alert" className="notice notice-danger"><div><p>{problems[problem] ?? problems.BACKEND_UNAVAILABLE}</p>{uncertain && <p>Workspace navigation is locked until you check this request or explicitly reload to reconcile. Stopping this page does not stop the CLI.</p>}{["UNAUTHENTICATED", "REAUTH_REQUIRED"].includes(problem) && <a href="/sign-in">Sign in again</a>}</div></div>}
    {revoked && <div role="status" className="settings-empty"><h3>Local access revoked</h3><p>The broker confirmed removal of this request and its local capability.</p><p className="supporting">Revocation does not guarantee stopping an already claimed browser or undo a run. Inspect run and vendor state separately before any new execution.</p></div>}
    {data && <>
      <dl className="queue-context"><div><dt>Request ID</dt><dd><code>{data.requestId}</code></dd></div><div><dt>{data.state === "redeemed" ? "Access expires" : "Request expires"}</dt><dd><time dateTime={new Date(data.expiresAt).toISOString()}>{new Date(data.expiresAt).toLocaleTimeString()}</time></dd></div><div><dt>Pairing status</dt><dd>{expired ? "Expired locally" : data.state === "pending" ? "Awaiting your confirmation" : data.state === "approving" ? "Approval in progress" : data.state === "approved" ? "Approved, awaiting CLI redemption" : "Redeemed by CLI"}</dd></div><div><dt>Server execution gate</dt><dd>{data.executionEnabled ? "Enabled by operator" : "Disabled"}</dd></div></dl>
      {expired ? <div role="status" className="settings-empty"><h3>This request has expired</h3><p>No approval is available. Expiry does not prove that an earlier run stopped. Inspect the CLI and run state before beginning another pairing.</p></div> : <>
        <div className="pairing-comparison"><h3>Compare with your terminal</h3><code className="technical-value">{data.comparison}</code><p className="supporting">The phrase is not a credential. If it differs from your own CLI, do not approve.</p></div>
        {data.runId && <div className="pairing-consequences"><h3>Exact run scope</h3><p><code className="wrap-identifier">{data.runId}</code></p><p className="supporting">Compare this run ID with your reviewed request and terminal. This worker can attempt only this run in the team you explicitly select. An unavailable run never falls back to another request.</p></div>}
        {data.dispatch && <div className="pairing-consequences"><h3>Automatic execution allowance</h3><p>At most {data.dispatch.maxRuns} paid browser sessions, each capped at three minutes. Claims consume the allowance even if execution fails. The dispatcher waits for independently approved plans and can start them automatically within this access window.</p><p className="supporting">Compare this budget with your own terminal. This limits session count and duration; provider billing remains separate. Any uncertain claim, result or cleanup stops this dispatcher for reconciliation.</p></div>}
        {pending && <form className="pairing-approval-form" onSubmit={(event) => { event.preventDefault(); void change("approve"); }}>
          {!memberships.length ? <p className="supporting">No teams are available to this account. Ask an owner for access; signing in does not grant membership.</p> : !eligible.length ? <p className="supporting">No eligible teams. Viewer access cannot pair a worker; developer, admin, or owner membership is required.</p> : <>
            <div className="field"><label htmlFor="pairing-team">Grant access to team</label><Dropdown id="pairing-team" value={selected?.id ?? ""} placeholder="Choose a team explicitly" disabled={Boolean(busy)} onValueChange={(id) => { setTeamId(id); setConfirmed(false); }} options={eligible.map((team) => ({ value: team.id, label: current(team.id)!.team.name, description: team.role }))} /><p className="supporting">This choice is separate from the sidebar team. Your team access is checked again before approval.</p></div>
            {selected && <dl className="queue-context"><div><dt>Selected team ID</dt><dd><code>{selected.id}</code></dd></div><div><dt>Your role</dt><dd>{selected.role}</dd></div></dl>}
            <div className="pairing-consequences"><h3>Access you are granting</h3><p>{data.dispatch ? `Automatic claims for at most ${data.dispatch.maxRuns} independently approved runs in this team, then reporting for each claimed run` : `One claim attempt for this team${data.runId ? " and the exact run shown above" : ""}, then reporting for that claimed run`}, under your current session. Access lasts at most ten minutes from approval and ends sooner if your verified token expires.</p><p>The opted-in CLI can continue immediately toward an already independently approved run. This screen does not select a run, approve its plan, claim it, or execute a browser.</p><p className="supporting">{data.executionEnabled ? "The server execution gate is enabled. Approve only when execution is separately authorized." : "The server execution gate is currently disabled. Pairing does not enable it; do not change execution settings without separate authorization."}</p></div>
            <label className="queue-attestation attestation"><input type="checkbox" checked={confirmed} disabled={Boolean(busy) || !selected} onChange={(event) => setConfirmed(event.target.checked)} />{data.dispatch ? "I compared this phrase and session allowance with my own CLI and authorize automatic dispatch for the selected team." : data.runId ? "I compared this phrase and exact run ID with my own CLI and authorize single-run access for the selected team." : "I compared this phrase with my own CLI and authorize single-run access for the selected team."}</label>
            <button type="submit" className="button button-primary" disabled={Boolean(busy) || !confirmed || !selected}>Approve worker access</button>
          </>}
        </form>}
        {granted && <div className="settings-empty" role="status"><h3>Worker access approved</h3>{data.teamId && current(data.teamId) ? <p>Team: {current(data.teamId)!.team.name} <code className="wrap-identifier">{data.teamId}</code></p> : <p>Team details are hidden because current membership is no longer available.</p>}<p>Access expires at <time dateTime={new Date(data.accessExpiresAt!).toISOString()}>{new Date(data.accessExpiresAt!).toLocaleTimeString()}</time>.</p><p className="supporting">This is local broker status, not evidence that a run was claimed, executed, or completed. The CLI may already be continuing.</p></div>}
        {data.state === "approving" && <p role="status" className="supporting">Another approval operation is in progress. Check status explicitly; do not resubmit.</p>}
        {data.state !== "pending" && <div className="form-actions"><button className="button button-danger-outline" type="button" disabled={Boolean(busy)} onClick={() => setConfirmRevoke(true)}>Revoke local access</button></div>}
      </>}
      <div className="form-actions"><button className="button button-secondary" type="button" disabled={Boolean(busy)} onClick={() => void load(data.requestId)}>Check pairing status</button></div>
    </>}
    <p className="supporting settings-footnote">No credentials are displayed or saved in this browser. Status changes require an explicit check; the local expiry clock is advisory and the broker enforces deadlines. Only the approving session can revoke granted access.</p>
    {confirmRevoke && data && !expired && <ConfirmSettingsChange title="Revoke this worker's local access?" confirmLabel="Confirm revocation" pending={busy === "revoke"} pendingLabel="Revoking access…" onCancel={() => setConfirmRevoke(false)} onConfirm={() => void change("revoke")}><p>This removes request <code>{data.requestId}</code> and its local capability, without automatically retrying a run.</p><p className="confirmation-warning">It does not guarantee stopping an already claimed browser or undoing run records. Inspect execution and cleanup separately.</p></ConfirmSettingsChange>}
  </TextPanel>;
}
