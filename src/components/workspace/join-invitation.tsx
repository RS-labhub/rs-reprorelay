"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { AppMark } from "@/components/ui/app-mark";
import { Icon } from "@/components/ui/icon";
import { TextPanel } from "@/components/ui/text-panel";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { parseInvitationInput, validInvitationSecret } from "@/lib/domain/invitation";
import { ConfirmSettingsChange, SettingsFeedback, useSettingsAction } from "./settings-feedback";
import { JoinAsciiBackground, JoinIllustration } from "./join-illustration";

export type InvitationPreview = FunctionArgs<typeof api.invitations.accept>["expected"];
export type JoinActions = { inspect: (token: string) => Promise<FunctionReturnType<typeof api.invitations.inspect>>; accept: (input: { token: string; expected: InvitationPreview; joinReviewed: boolean }) => Promise<unknown> };
type Props = { session: "ready" | "signed_out" | "loading" | "unavailable"; accountName?: string; actions?: JoinActions };

export function JoinInvitation(props: Props) {
  const [entry, setEntry] = useState<{ token: string; revision: number; safe: boolean }>();
  const [navigationLocked, setNavigationLocked] = useState(false);
  const revision = useRef(0);
  const initiallyCaptured = useRef(false);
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
    if (!initiallyCaptured.current) { initiallyCaptured.current = true; capture(); }
    window.addEventListener("hashchange", capture);
    return () => window.removeEventListener("hashchange", capture);
  }, []);
  return <main className="invitation-page">
    <JoinAsciiBackground />
    <header className="invitation-brand"><a className="join-brand-lockup" role="link" href={!entry || navigationLocked ? undefined : "/"} aria-label="R's ReproRelay, home" aria-disabled={!entry || navigationLocked}><AppMark size={28} /><span><span className="sr-only">R</span>&apos;s ReproRelay</span></a><div className="join-header-actions"><HomeLink disabled={!entry || navigationLocked} /><ThemeToggle /></div></header>
    <div className="join-layout">
      <section className="join-intro" aria-labelledby="join-heading">
        <h1 id="join-heading">Join a team</h1>
        <p>Good work happens together.</p>
        <JoinIllustration />
      </section>
      <div className="join-task">{!entry ? <TextPanel id="invitation-preparing" title="Your invitation"><p role="status">Preparing invitation…</p></TextPanel> : <JoinForm key={`${entry.revision}:${props.session}`} {...props} initialToken={entry.token} safe={entry.safe} onNavigationLockChange={setNavigationLocked} />}</div>
    </div>
  </main>;
}

function HomeLink({ disabled = false }: { disabled?: boolean }) {
  // A full navigation clears the in-memory invitation and avoids prefetching while a fragment is present.
  return <a className="join-back" role="link" href={disabled ? undefined : "/"} aria-label="Back to home" aria-disabled={disabled}><Icon name="arrowLeft" /><span className="join-home-label">Back to home</span><span className="join-home-compact">Home</span></a>;
}

function JoinForm({ session, accountName, actions, initialToken, safe, onNavigationLockChange }: Props & { initialToken: string; safe: boolean; onNavigationLockChange: (locked: boolean) => void }) {
  const [value, setValue] = useState(initialToken);
  const [preview, setPreview] = useState<InvitationPreview>();
  const [reviewed, setReviewed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [joined, setJoined] = useState(false);
  const [alreadyMember, setAlreadyMember] = useState<string>();
  useEffect(() => { if (alreadyMember) document.getElementById("invitation-already-member")?.focus(); }, [alreadyMember]);
  const [invalid, setInvalid] = useState(false);
  const action = useSettingsAction(undefined, "Invitation details", { INVITATION_UNAVAILABLE: "This invitation is unavailable, expired, revoked or already used. Ask a team owner for a new one." });
  useEffect(() => {
    onNavigationLockChange(action.disabled);
    return () => onNavigationLockChange(false);
  }, [action.disabled, onNavigationLockChange]);
  const heading = useRef<HTMLHeadingElement>(null);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!preview) return;
    const tick = () => { if (Date.now() >= preview.expiresAt) { setExpired(true); setValue(""); setPreview(undefined); setConfirming(false); setReviewed(false); } };
    tick(); const timer = window.setInterval(tick, 1000); return () => window.clearInterval(timer);
  }, [preview]);
  if (!safe) return <TextPanel id="invitation-unsafe" title="Let’s try a new link"><p role="alert">This invitation could not be opened safely. Close this tab and ask a team owner for a new link.</p></TextPanel>;
  if (session === "loading") return <TextPanel id="invitation-loading" title="Your invitation"><p role="status">Checking your session…</p></TextPanel>;
  if (session === "unavailable") return <TextPanel id="invitation-unavailable" title="Let’s get you reconnected"><p role="alert">We couldn’t confirm your connection. Reconnect, then reopen your invitation link.</p></TextPanel>;
  if (session === "signed_out") return <TextPanel id="invitation-signin" title="Sign in before joining" description="Sign in to review your invitation."><div className="join-signin-actions"><a className="button button-primary" href="/sign-in?from=join">Sign in<Icon name="arrow" /></a></div><p className="join-signup">New to ReproRelay? <a href="/sign-up?from=join">Create account</a></p><p className="join-handoff">After signing in, reopen your invitation or paste its code.</p><p className="join-privacy"><Icon name="shield" />Your code isn’t saved across sign-in.</p></TextPanel>;
  if (joined) return <TextPanel id="invitation-joined" title="You joined the team"><div className="join-success-mark"><Icon name="check" /></div><p role="status">You’re in. Open your workspace to get started.</p><div className="form-actions join-success-actions"><a className="button button-primary" href="/app">Open workspace<Icon name="arrow" /></a></div></TextPanel>;
  if (alreadyMember) return <TextPanel id="invitation-already-member" title="You’re already on the team" focusableHeading><p role="status">{accountName || "Your account"} already belongs to <strong>{alreadyMember}</strong>. Your role stays the same.</p><div className="form-actions join-success-actions"><a className="button button-primary" href="/app">Open workspace<Icon name="arrow" /></a></div></TextPanel>;
  return <TextPanel id="invitation-review" title={preview ? "Review your invitation" : "Your invitation"}>
    <div className="join-account"><span className="join-account-icon"><Icon name="team" /></span><div><span className="supporting">Joining as</span><strong>{accountName || "Your signed-in account"}</strong></div></div>
    <SettingsFeedback action={action} />
    {expired && <p role="alert">The displayed invitation has expired. Ask a current owner for a new link.</p>}
    {!action.problem && !expired && <>
      {!preview && <form className="settings-form" onSubmit={async event => {
        event.preventDefault(); if (!actions || action.disabled) return;
        const token = parseInvitationInput(value, window.location.origin);
        if (!token) { setInvalid(true); return; }
        let result: FunctionReturnType<typeof api.invitations.inspect> | undefined;
        if (await action.perform(async () => { result = await actions.inspect(token); }, "") && result) {
          const { alreadyMember, ...details } = result;
          setReviewed(false);
          if (alreadyMember) { setValue(""); setAlreadyMember(details.teamName); }
          else { setValue(token); setPreview(details); requestAnimationFrame(() => heading.current?.focus()); }
        }
      }}><fieldset disabled={action.disabled}><div className="field"><label htmlFor="invitation-secret">Private invitation link or code</label><input id="invitation-secret" type="password" autoComplete="off" spellCheck={false} placeholder="Paste your link or code" maxLength={2048} value={value} aria-invalid={invalid} aria-describedby="invitation-secret-hint" onChange={event => { setValue(event.target.value); setInvalid(false); setPreview(undefined); setReviewed(false); }} /><p id="invitation-secret-hint" className="supporting">Use the invitation from your team owner.</p>{invalid && <p role="alert" className="field-error">Use a valid invitation code or a /join link from this app&apos;s origin.</p>}</div><button type="submit" className="button button-primary" disabled={action.disabled || !value}>{action.pending ? "Checking invitation…" : "Review invitation"}<Icon name="arrow" /></button></fieldset></form>}
      {preview && <section className="invitation-preview" aria-labelledby="invitation-team-heading"><h3 id="invitation-team-heading" ref={heading} tabIndex={-1}>{preview.teamName}</h3><dl className="team-details"><div className="join-team-id"><dt>Team ID</dt><dd><code>{preview.teamId}</code></dd></div><div><dt>Invited role</dt><dd className="invite-role">{preview.role}</dd></div><div><dt>Expires</dt><dd>{new Date(preview.expiresAt).toLocaleString()}</dd></div></dl><p className="supporting">{preview.role === "admin" ? "Manage targets and independently review runs and evidence. Membership stays owner-managed." : preview.role === "developer" ? "Submit reports and execute approved runs. You cannot approve runs or manage access." : "Read team records with viewer access."}</p><p className="supporting join-profile-note">Your name is visible to teammates; your verified email is visible to owners.</p><label className="attestation"><input type="checkbox" disabled={action.disabled} checked={reviewed} onChange={event => setReviewed(event.target.checked)} />I reviewed this exact team and role and want this account to join.</label><div className="form-actions"><button type="button" className="button button-primary" disabled={!reviewed || action.disabled} onClick={() => setConfirming(true)}>Join this team<Icon name="arrow" /></button><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setPreview(undefined); setValue(""); setReviewed(false); }}>Use another invitation</button></div></section>}
    </>}
    {!preview && !action.problem && !expired && <p className="join-privacy"><Icon name="shield" />Not saved to browser storage.</p>}
    <nav className="join-navigation" aria-label="Invitation navigation"><a className="join-back" href={action.disabled ? undefined : "/app"} aria-disabled={action.disabled}>Continue to workspace<Icon name="arrow" /></a></nav>
    {confirming && preview && !action.problem && <ConfirmSettingsChange title="Join this team?" confirmLabel="Confirm joining team" intent="primary" pendingLabel="Joining team…" pending={action.pending} onCancel={() => setConfirming(false)} onConfirm={async () => {
      if (!actions) return;
      const expected = preview, token = value;
      const success = await action.perform(() => actions.accept({ token, expected, joinReviewed: reviewed }), "Team membership confirmed.");
      setValue(""); setPreview(undefined); setConfirming(false); setReviewed(false); if (success) setJoined(true);
    }}><p>Join <strong>{preview.teamName}</strong> as <strong>{preview.role}</strong> using {accountName || "your current account"}?</p><p>This changes team membership only. It does not approve or execute any run.</p></ConfirmSettingsChange>}
  </TextPanel>;
}
