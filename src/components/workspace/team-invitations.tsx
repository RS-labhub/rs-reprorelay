"use client";

import { useEffect, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { Dropdown } from "@/components/ui/dropdown";
import { invitationHash, invitationRoles, newInvitationSecret, type InvitationRole } from "@/lib/domain/invitation";
import { ConfirmSettingsChange, type useSettingsAction } from "./settings-feedback";

export type InvitationList = FunctionReturnType<typeof api.invitations.list>;
export type InvitationActions = {
  create: (input: { tokenHash: string; role: InvitationRole; grantReviewed: boolean }) => Promise<{ invitationId: InvitationList[number]["invitationId"]; expiresAt: number }>;
  revoke: (invitationId: InvitationList[number]["invitationId"]) => Promise<unknown>;
};
export function TeamInvitations({ invitations, actions, action, teamName }: { invitations: InvitationList; actions: InvitationActions; action: ReturnType<typeof useSettingsAction>; teamName: string }) {
  const [role, setRole] = useState<InvitationRole>("viewer");
  const [reviewed, setReviewed] = useState(false);
  const [created, setCreated] = useState<{ invitationId: string; code: string; url: string; expiresAt: number; role: InvitationRole }>();
  const [revoke, setRevoke] = useState<InvitationList[number]>();
  const [now, setNow] = useState(0);
  useEffect(() => { const tick = () => setNow(Date.now()); tick(); const timer = window.setInterval(tick, 1000); return () => window.clearInterval(timer); }, []);
  const availableLink = created && !action.problem && created.expiresAt > now && invitations.some(invite => invite.invitationId === created.invitationId && invite.state === "pending") ? created : undefined;
  if (created && (action.problem || created.expiresAt <= now || invitations.some(invite => invite.invitationId === created.invitationId && invite.state !== "pending"))) setCreated(undefined);
  const currentRevoke = revoke && invitations.find(invite => invite.invitationId === revoke.invitationId && invite.state === "pending");
  return <section className="invitation-controls" aria-labelledby="team-invitations-heading">
    <div className="section-heading"><h3 id="team-invitations-heading">Team invitations</h3><p className="supporting">Share a private join code or link. It expires after 24 hours and can be used once by anyone who has it.</p></div>
    <form className="settings-form" onSubmit={async event => {
      event.preventDefault();
      if (!reviewed || action.disabled) return;
      let result: typeof created;
      const success = await action.perform(async () => {
        const token = newInvitationSecret();
        const record = await actions.create({ tokenHash: await invitationHash(token), role, grantReviewed: true });
        result = { ...record, role, code: token, url: `${window.location.origin}/join#${token}` };
      }, "Invitation created. Copy the code or link now; it cannot be recovered after leaving this view.");
      if (success) { setCreated(result); setReviewed(false); }
    }}>
      <fieldset disabled={action.disabled || invitations.length >= 50}>
        <div className="field"><label htmlFor="invitation-role">Invited role</label><Dropdown id="invitation-role" value={role} onValueChange={value => { setRole(value as InvitationRole); setReviewed(false); }} options={invitationRoles.map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} disabled={action.disabled || invitations.length >= 50} /></div>
        <p className="supporting">{role === "admin" ? "Admins can register targets, approve other people's runs and review evidence/proposals, but cannot manage membership." : role === "developer" ? "Developers can submit reports and execute independently approved runs, but cannot approve runs or change access." : "Viewers can read team records only. They cannot submit, approve or execute runs."} Owner access is not offered through invitation links.</p>
        <label className="attestation"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />I authorize one recipient with this code or link to join {teamName} as {role}.</label>
        <div className="form-actions"><button type="submit" className="button button-primary" disabled={!reviewed || action.disabled || invitations.length >= 50}>Create join code</button></div>
      </fieldset>
    </form>
    {availableLink && <p className="supporting">This invitation grants <strong>{availableLink.role}</strong> access to <strong>{teamName}</strong>. Changing the role above does not change this invitation.</p>}
    {invitations.length >= 50 && <p role="status" className="supporting">The initial limit is 50 stored invitations per team, including closed invitations. No new link can be created.</p>}
    {availableLink && <InvitationCopy key={availableLink.invitationId} invitation={availableLink} disabled={action.disabled} onHide={() => setCreated(undefined)} />}
    {!invitations.length ? <p className="supporting">No invitations created yet.</p> : <ul className="settings-list" aria-label="Team invitations">{invitations.map(invite => <li className="settings-row" key={invite.invitationId}><div className="settings-row-content"><strong>{invite.role} invitation</strong><p className="supporting">{invite.state === "pending" && invite.expiresAt <= now ? "Expired" : invite.state} · {new Date(invite.expiresAt).toLocaleString()}</p><code>{invite.invitationId}</code></div>{invite.state === "pending" && <button type="button" className="button button-danger-outline" disabled={action.disabled} aria-label={`Revoke invitation ${invite.invitationId}`} onClick={() => setRevoke(invite)}>Revoke</button>}</li>)}</ul>}
    <p className="supporting">Revoking an invitation disables both the code and the link. Existing members keep their access.</p>
    {currentRevoke && <ConfirmSettingsChange title="Revoke this invitation?" confirmLabel="Revoke invitation" pending={action.pending} onCancel={() => setRevoke(undefined)} onConfirm={async () => { const id = currentRevoke.invitationId; if (await action.perform(() => actions.revoke(id), "Invitation revoked.")) { if (created?.invitationId === id) setCreated(undefined); } setRevoke(undefined); }}><p>Team: <strong>{teamName}</strong></p><p>Role: <strong>{currentRevoke.role}</strong>. A recipient will no longer be able to accept this link. Existing members keep their access.</p></ConfirmSettingsChange>}
  </section>;
}

function InvitationCopy({ invitation, disabled, onHide }: { invitation: { code: string; url: string; expiresAt: number }; disabled: boolean; onHide: () => void }) {
  const [manualCopy, setManualCopy] = useState<"code" | "link">();
  const [copied, setCopied] = useState<"code" | "link">();
  async function copy(kind: "code" | "link") {
    setCopied(undefined);
    setManualCopy(undefined);
    try { await navigator.clipboard.writeText(kind === "code" ? invitation.code : invitation.url); setCopied(kind); }
    catch { setManualCopy(kind); }
  }
  return <div className="notice invitation-copy"><div><h4>Copy this invitation privately</h4><p className="supporting">Expires {new Date(invitation.expiresAt).toLocaleString()}. The recipient can paste the code in Join a team.</p><div className="form-actions"><button type="button" className="button button-secondary" disabled={disabled} onClick={() => void copy("code")}>Copy join code</button><button type="button" className="button button-secondary" disabled={disabled} onClick={() => void copy("link")}>Copy invitation link</button><button type="button" className="button button-secondary" disabled={disabled} onClick={onHide}>Hide invitation</button></div>{copied && <p role="status">{copied === "code" ? "Join code" : "Invitation link"} copied. Share it only through a trusted private channel.</p>}{manualCopy && <div className="field"><label htmlFor="manual-invitation">{manualCopy === "code" ? "Join code" : "Invitation link"} for manual copy</label><input id="manual-invitation" readOnly autoComplete="off" spellCheck={false} value={manualCopy === "code" ? invitation.code : invitation.url} onFocus={event => event.target.select()} /><p className="supporting">Clipboard access was denied. Select this {manualCopy} manually and keep it private.</p></div>}</div></div>;
}
