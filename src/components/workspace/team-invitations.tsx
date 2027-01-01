"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { Dropdown } from "@/components/ui/dropdown";
import { Icon } from "@/components/ui/icon";
import { useCopyFeedback } from "./use-copy-feedback";
import { invitationHash, invitationRoles, MAX_EXPIRY_HOURS, MAX_JOIN_COUNT, newInvitationSecret, validInvitationLimits, type InvitationRole } from "@/lib/domain/invitation";
import { ConfirmSettingsChange, type useSettingsAction } from "./settings-feedback";

export type InvitationList = FunctionReturnType<typeof api.invitations.list>;
export type InvitationActions = {
  create: (input: { tokenHash: string; role: InvitationRole; grantReviewed: boolean; maxUses?: number; expiryHours?: number }) => Promise<{ invitationId: InvitationList[number]["invitationId"]; expiresAt: number }>;
  removeUnused: (invitationId: InvitationList[number]["invitationId"]) => Promise<unknown>;
  revoke: (invitationId: InvitationList[number]["invitationId"]) => Promise<unknown>;
};
export function TeamInvitations({ invitations, actions, action, teamName, names }: { invitations: InvitationList; actions: InvitationActions; action: ReturnType<typeof useSettingsAction>; teamName: string; names: Map<string, string> }) {
  const [role, setRole] = useState<InvitationRole>("viewer");
  const [reviewed, setReviewed] = useState(false);
  const [limit, setLimit] = useState("1");
  const [duration, setDuration] = useState("24");
  const maxUses = Number(limit), expiryHours = Number(duration);
  const valid = validInvitationLimits(maxUses, expiryHours);
  const [created, setCreated] = useState<{ invitationId: string; code: string; url: string; expiresAt: number; role: InvitationRole; maxUses: number }>();
  const [removal, setRemoval] = useState<InvitationList[number]>();
  const [page, setPage] = useState(0);
  const pageCount = Math.ceil(invitations.length / 5);
  const currentPage = Math.max(0, Math.min(page, pageCount - 1));
  const currentRemoval = removal && invitations.find(invite => invite.invitationId === removal.invitationId && invite.state === removal.state && invite.joined?.length === 0);
  const [revoke, setRevoke] = useState<InvitationList[number]>();
  const [now, setNow] = useState(0);
  useEffect(() => { const tick = () => setNow(Date.now()); tick(); const timer = window.setInterval(tick, 1000); return () => window.clearInterval(timer); }, []);
  const availableLink = created && !action.problem && created.expiresAt > now && invitations.some(invite => invite.invitationId === created.invitationId && invite.state === "pending") ? created : undefined;
  if (created && (action.problem || created.expiresAt <= now || invitations.some(invite => invite.invitationId === created.invitationId && invite.state !== "pending"))) setCreated(undefined);
  const currentRevoke = revoke && invitations.find(invite => invite.invitationId === revoke.invitationId && invite.state === "pending");
  return <section className="invitation-controls" aria-labelledby="team-invitations-heading">
    <div className="section-heading"><h3 id="team-invitations-heading">Team invitations</h3>{!availableLink && <p>Anyone with the link or code can join until it expires or reaches its limit. Share it privately.</p>}</div>
    {availableLink ? <InvitationCopy key={availableLink.invitationId} teamName={teamName} invitation={availableLink} disabled={action.disabled} onHide={() => setCreated(undefined)} /> : <form className="settings-form invitation-form" onSubmit={async event => {
      event.preventDefault();
      if (!reviewed || !valid || action.disabled) return;
      let result: typeof created;
      const success = await action.perform(async () => {
        const token = newInvitationSecret();
        const limits = maxUses === 1 && expiryHours === 24 ? {} : { maxUses, expiryHours };
        const record = await actions.create({ tokenHash: await invitationHash(token), role, grantReviewed: true, ...limits });
        result = { ...record, role, maxUses, code: token, url: `${window.location.origin}/join#${token}` };
      }, "");
      if (success) { setPage(0); setCreated(result); setReviewed(false); }
    }}>
      <fieldset disabled={action.disabled || invitations.length >= 50}>
        <div className="invite-fields">
        <div className="field"><label htmlFor="invitation-role">Invited role</label><Dropdown id="invitation-role" value={role} onValueChange={value => { setRole(value as InvitationRole); setReviewed(false); }} options={invitationRoles.map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} disabled={action.disabled || invitations.length >= 50} /></div>
          <div className="field"><label htmlFor="invite-max">Max people</label><input id="invite-max" type="number" min={1} max={MAX_JOIN_COUNT} required value={limit} onChange={event => { setLimit(event.target.value); setReviewed(false); }} /></div>
          <div className="field"><label htmlFor="invite-hours">Expiry (hours)</label><input id="invite-hours" type="number" min={1} max={MAX_EXPIRY_HOURS} required value={duration} onChange={event => { setDuration(event.target.value); setReviewed(false); }} /></div>
        </div>
        <p className="supporting">{role === "admin" ? "Admins can register targets, approve others’ runs and review evidence and proposals. They cannot manage members." : role === "developer" ? "Developers can submit reports and execute approved runs. They cannot approve runs or manage members." : "Viewers can read team records only."}</p>
        {!valid && <p role="alert" className="field-error">Enter whole numbers: 1 to {MAX_JOIN_COUNT} people and 1 to {MAX_EXPIRY_HOURS} hours.</p>}
        <label className="attestation"><input type="checkbox" disabled={!valid} checked={reviewed} onChange={event => setReviewed(event.target.checked)} /><span>{valid ? `I authorize ${maxUses === 1 ? "one recipient" : `up to ${maxUses} people`} to join ${teamName} as ${role} within ${expiryHours} ${expiryHours === 1 ? "hour" : "hours"}.` : "Confirm the invitation limits."}</span></label>
        <div className="form-actions"><button type="submit" className="button button-primary" disabled={!reviewed || !valid || action.disabled || invitations.length >= 50}>Create join code</button></div>
      </fieldset>
    </form>}
    {invitations.length >= 50 && <p role="status" className="supporting">The initial limit is 50 stored invitations per team, including closed invitations. No new link can be created.</p>}
    {invitations.length > 0 && <div className="invitation-history">
      <h4>Invitation history</h4>
      <ul className="settings-list" aria-label="Team invitations">{invitations.slice(currentPage * 5, currentPage * 5 + 5).map(invite => {
        const state = invite.state === "pending" && invite.expiresAt <= now ? "expired" : invite.state;
        return <li className="settings-row" key={invite.invitationId}>
          <div className="settings-row-content"><strong className="invite-role">{invite.role}</strong> · <span className="supporting">{state}</span>
            <p className="supporting">{invite.issuedBy ? `Created by ${names.get(invite.issuedBy) ?? "a former member"} · ` : "Created "}{formatExpiry(invite.createdAt)}</p>
            <p className="supporting">{availableLink?.invitationId === invite.invitationId && "Shown above · "}{state === "pending" ? "Expires" : "Original expiry"} {formatExpiry(invite.expiresAt)}</p>
            {invite.joined?.length ? <details><summary>{invite.joined.length} of {invite.maxUses} joined</summary><ul>{invite.joined.map(subject => <li key={subject}>{names.get(subject) ?? "Former member"}</li>)}</ul></details> : <p className="supporting">{invite.joined ? `0 of ${invite.maxUses} joined` : "Join history unavailable"}</p>}
          </div>
          {state === "pending" && <button type="button" className="button button-danger-outline" disabled={action.disabled} aria-label={`Revoke invitation ${invite.invitationId}`} onClick={() => setRevoke(invite)}>Revoke</button>}
          {invite.joined?.length === 0 && state !== "accepted" && <button type="button" className="button button-danger-outline" disabled={action.disabled} aria-label={`Delete unused invitation ${invite.invitationId}`} onClick={() => setRemoval(invite)}>Delete</button>}
        </li>;
      })}</ul>
      {pageCount > 1 && <div className="invite-pages"><button type="button" className="button button-secondary" disabled={action.disabled || !currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button><span className="supporting" role="status">{currentPage + 1} of {pageCount}</span><button type="button" className="button button-secondary" disabled={action.disabled || currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></div>}
    </div>}
    {currentRemoval && <ConfirmSettingsChange title="Delete unused invitation?" confirmLabel="Delete invitation" pendingLabel="Deleting…" pending={action.pending} onCancel={() => setRemoval(undefined)} onConfirm={async () => {
      const id = currentRemoval.invitationId;
      if (await action.perform(() => actions.removeUnused(id), "Unused invitation deleted.") && created?.invitationId === id) setCreated(undefined);
      setRemoval(undefined);
    }}><p>Delete the {currentRemoval.role} invitation for <strong>{teamName}</strong> created {formatExpiry(currentRemoval.createdAt)}?</p><p>The code and link will stop working. No one has joined with them. The deletion remains in the audit history.</p></ConfirmSettingsChange>}
    {currentRevoke && <ConfirmSettingsChange title="Revoke this invitation?" confirmLabel="Revoke invitation" pending={action.pending} onCancel={() => setRevoke(undefined)} onConfirm={async () => { const id = currentRevoke.invitationId; if (await action.perform(() => actions.revoke(id), "Invitation revoked.")) { if (created?.invitationId === id) setCreated(undefined); } setRevoke(undefined); }}><p>Team: <strong>{teamName}</strong></p><p>Role: <strong>{currentRevoke.role}</strong>. A recipient will no longer be able to accept this link. Existing members keep their access.</p></ConfirmSettingsChange>}
  </section>;
}

function formatExpiry(time: number) {
  return new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function InvitationCopy({ invitation, teamName, disabled, onHide }: { invitation: { code: string; url: string; expiresAt: number; role: InvitationRole; maxUses: number }; teamName: string; disabled: boolean; onHide: () => void }) {
  const [revealed, setRevealed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const { copied, failed: manualCopy, copy: write, reset } = useCopyFeedback<"code" | "link">();
  const copy = (kind: "code" | "link") => write(kind === "code" ? invitation.code : invitation.url, kind);
  return <div className="invitation-copy">
    <div><h4 ref={heading} tabIndex={-1}>Join code ready for {teamName}</h4>
      <p className="supporting"><strong className="invite-role">{invitation.role}</strong> access · {invitation.maxUses === 1 ? "Single use" : `Up to ${invitation.maxUses} people`} <span className="invite-expiry">Expires {formatExpiry(invitation.expiresAt)}</span></p>
    </div>
    <div className="invitation-secret">
      <code>{revealed ? invitation.code : "•••• •••• •••• ••••"}</code>
      <button type="button" className="button button-secondary" disabled={disabled} onClick={() => { reset(); setRevealed(!revealed); }}>{revealed ? "Mask code" : "Show code"}</button>
    </div>
    <div className="form-actions">
      <button type="button" className="button button-primary" disabled={disabled} onClick={() => void copy("code")}><Icon name={copied === "code" ? "check" : "copy"} />Copy join code</button>
      <button type="button" className="button button-secondary" disabled={disabled} onClick={() => void copy("link")}><Icon name={copied === "link" ? "check" : "copy"} />Copy invitation link</button>
    </div>
    {copied && <p className="sr-only" role="status">{copied === "code" ? "Join code" : "Invitation link"} copied. Share it privately.</p>}
    {manualCopy && <div className="field"><label htmlFor="manual-invitation">{manualCopy === "code" ? "Join code" : "Invitation link"} for manual copy</label><input id="manual-invitation" readOnly autoComplete="off" spellCheck={false} value={manualCopy === "code" ? invitation.code : invitation.url} onFocus={event => event.target.select()} /><p className="supporting">Clipboard access was denied. Select this {manualCopy} manually and keep it private.</p></div>}
    <div className="invitation-dismiss"><p className="supporting">Copy before leaving. You can’t reopen this code once hidden.</p><button type="button" className="button button-secondary" disabled={disabled} onClick={onHide}>Hide invitation</button></div>
  </div>;
}
