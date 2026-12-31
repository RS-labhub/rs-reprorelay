"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { AppMark } from "@/components/ui/app-mark";
import { TextPanel } from "@/components/ui/text-panel";
import { parseInvitationInput, validInvitationSecret } from "@/lib/domain/invitation";
import { ConfirmSettingsChange, SettingsFeedback, useSettingsAction } from "./settings-feedback";

export type InvitationPreview = FunctionReturnType<typeof api.invitations.inspect>;
export type JoinActions = { inspect: (token: string) => Promise<InvitationPreview>; accept: (input: { token: string; expected: InvitationPreview; joinReviewed: boolean }) => Promise<unknown> };
type Props = { session: "ready" | "signed_out" | "loading" | "unavailable"; accountName?: string; actions?: JoinActions };

export function JoinInvitation(props: Props) {
  const [entry, setEntry] = useState<{ token: string; revision: number; safe: boolean }>();
  const revision = useRef(0);
  const previouslyReady = useRef(false);
  useEffect(() => {
    if (props.session === "ready") previouslyReady.current = true;
    else if (previouslyReady.current) { previouslyReady.current = false; setEntry(current => current ? { ...current, token: "" } : current); }
  }, [props.session]);
  useEffect(() => {
    const capture = () => {
      const token = window.location.hash.slice(1);
      try { window.history.replaceState(null, "", window.location.pathname); setEntry({ token: validInvitationSecret(token) ? token : "", revision: ++revision.current, safe: true }); }
      catch { setEntry({ token: "", revision: ++revision.current, safe: false }); }
    };
    capture();
    window.addEventListener("hashchange", capture);
    return () => window.removeEventListener("hashchange", capture);
  }, []);
  return <main className="invitation-page"><header className="invitation-brand"><AppMark size={28} /><span>R&apos;s ReproRelay</span>{props.session !== "ready" && <HomeLink />}</header><h1>Join a team</h1><p className="supporting">An invitation grants only the team role its owner chose. It never approves a run or starts a browser.</p>{!entry ? <p role="status">Preparing invitation…</p> : <JoinForm key={`${entry.revision}:${props.session}`} {...props} initialToken={entry.token} safe={entry.safe} />}</main>;
}

function HomeLink({ disabled = false }: { disabled?: boolean }) {
  // A full navigation clears the in-memory invitation and avoids prefetching while a fragment is present.
  return <a className="button button-secondary" href={disabled ? undefined : "/"} aria-disabled={disabled}>Back to home</a>;
}

function JoinForm({ session, accountName, actions, initialToken, safe }: Props & { initialToken: string; safe: boolean }) {
  const [value, setValue] = useState(initialToken);
  const [preview, setPreview] = useState<InvitationPreview>();
  const [reviewed, setReviewed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [joined, setJoined] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const action = useSettingsAction(undefined, "Invitation details");
  const heading = useRef<HTMLHeadingElement>(null);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!preview) return;
    const tick = () => { if (Date.now() >= preview.expiresAt) { setExpired(true); setValue(""); setPreview(undefined); setConfirming(false); setReviewed(false); } };
    tick(); const timer = window.setInterval(tick, 1000); return () => window.clearInterval(timer);
  }, [preview]);
  if (!safe) return <p role="alert">The invitation could not be opened safely. Close this tab and ask the owner for a new link.</p>;
  if (session === "loading") return <p role="status">Checking your session…</p>;
  if (session === "unavailable") return <p role="alert">Your session or backend connection could not be confirmed. Invitation details are hidden. Reopen your original link after reconnecting.</p>;
  if (session === "signed_out") return <TextPanel id="invitation-signin" title="Sign in before joining"><p>Sign in or create an account, then reopen the original invitation link or paste it here. Ask your team owner for a link if you don’t have one.</p><p className="supporting">For privacy, this page removes the invitation code from the address bar and does not save it across sign-in.</p><div className="form-actions"><a className="button button-primary" href="/sign-in?from=join">Sign in</a><a className="button button-secondary" href="/sign-up?from=join">Create account</a></div></TextPanel>;
  if (joined) return <TextPanel id="invitation-joined" title="You joined the team"><p role="status">Membership was confirmed. Open your workspace and select the team to see your current role and records.</p><div className="form-actions"><a className="button button-primary" href="/app">Open workspace</a><HomeLink /></div></TextPanel>;
  return <TextPanel id="invitation-review" title="Review your invitation" description={`Joining as ${accountName || "your signed-in account"}. Switch accounts before continuing if this is not the intended recipient.`}>
    <SettingsFeedback action={action} />
    {expired && <p role="alert">The displayed invitation has expired. Ask a current owner for a new link.</p>}
    {!action.problem && !expired && <>
      {!preview && <form className="settings-form" onSubmit={async event => {
        event.preventDefault(); if (!actions || action.disabled) return;
        const token = parseInvitationInput(value, window.location.origin);
        if (!token) { setInvalid(true); return; }
        let result: InvitationPreview | undefined;
        if (await action.perform(async () => { result = await actions.inspect(token); }, "Invitation loaded. Review the exact team and role before accepting.")) { setValue(token); setPreview(result); setReviewed(false); requestAnimationFrame(() => heading.current?.focus()); }
      }}><fieldset disabled={action.disabled}><div className="field"><label htmlFor="invitation-secret">Private invitation link or code</label><input id="invitation-secret" type="password" autoComplete="off" spellCheck={false} maxLength={2048} value={value} aria-invalid={invalid} aria-describedby="invitation-secret-hint" onChange={event => { setValue(event.target.value); setInvalid(false); setPreview(undefined); setReviewed(false); }} /><p id="invitation-secret-hint" className="supporting">Paste a code or link from a team owner. This value is kept in memory, not browser storage.</p>{invalid && <p role="alert" className="field-error">Use a valid invitation code or a /join link from this app&apos;s origin.</p>}</div><button type="submit" className="button button-secondary" disabled={action.disabled || !value}>{action.pending ? "Checking invitation…" : "Review invitation"}</button></fieldset></form>}
      {preview && <section className="invitation-preview" aria-labelledby="invitation-team-heading"><h3 id="invitation-team-heading" ref={heading} tabIndex={-1}>{preview.teamName}</h3><dl className="team-details"><div><dt>Team ID</dt><dd><code>{preview.teamId}</code></dd></div><div><dt>Invited role</dt><dd>{preview.role}</dd></div><div><dt>Expires</dt><dd>{new Date(preview.expiresAt).toLocaleString()}</dd></div></dl><p className="supporting">{preview.role === "admin" ? "Admins manage targets and independently approve/review runs and evidence. They cannot manage membership." : preview.role === "developer" ? "Developers submit reports and may execute separately approved runs. They cannot approve runs or manage access." : "Viewers can read team records only."} Accepting consumes this one-use invitation. Current membership and owner authority are checked again.</p><label className="attestation"><input type="checkbox" disabled={action.disabled} checked={reviewed} onChange={event => setReviewed(event.target.checked)} />I reviewed this exact team and role and want this account to join.</label><div className="form-actions"><button type="button" className="button button-primary" disabled={!reviewed || action.disabled} onClick={() => setConfirming(true)}>Join this team</button><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setPreview(undefined); setValue(""); setReviewed(false); }}>Use another invitation</button></div></section>}
    </>}
    <div className="form-actions"><HomeLink disabled={action.disabled} /><a className="button button-secondary" href={action.disabled ? undefined : "/app"} aria-disabled={action.disabled}>Back to workspace</a></div>
    {confirming && preview && !action.problem && <ConfirmSettingsChange title="Join this team?" confirmLabel="Confirm joining team" intent="primary" pendingLabel="Joining team…" pending={action.pending} onCancel={() => setConfirming(false)} onConfirm={async () => {
      if (!actions) return;
      const expected = preview, token = value;
      const success = await action.perform(() => actions.accept({ token, expected, joinReviewed: reviewed }), "Team membership confirmed.");
      setValue(""); setPreview(undefined); setConfirming(false); setReviewed(false); if (success) setJoined(true);
    }}><p>Join <strong>{preview.teamName}</strong> as <strong>{preview.role}</strong> using {accountName || "your current account"}?</p><p>This changes team membership only. It does not approve or execute any run.</p></ConfirmSettingsChange>}
  </TextPanel>;
}
