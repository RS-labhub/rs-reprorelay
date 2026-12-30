"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Role } from "@/lib/domain/permissions";
import { can, roles } from "@/lib/domain/permissions";
import { Dropdown } from "@/components/ui/dropdown";
import { TextPanel } from "@/components/ui/text-panel";
import type { TeamMembers, VisibleMembership } from "./types";
import { ConfirmSettingsChange, SettingsFeedback, useSettingsAction } from "./settings-feedback";
import { TeamInvitations, type InvitationActions, type InvitationList } from "./team-invitations";
import { LeaveTeam, type LeaveTeamAction } from "./leave-team";
import { DeleteTeam, type TeamDeletion } from "./delete-team";

export type AccessActions = {
  setMember: (subject: string, role: Role) => Promise<unknown>;
  removeMember: (subject: string) => Promise<unknown>;
  leave?: LeaveTeamAction;
};
const roleOptions = roles.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
const roleDescription: Record<Role, string> = {
  owner: "Full team access, including changing membership and granting owner access.",
  admin: "Register targets, independently approve runs, and review proposals. Cannot manage membership.",
  developer: "Submit reports and execute independently approved runs. Cannot approve runs or change access.",
  viewer: "Read team records only. Cannot submit, approve, or execute runs.",
};

export function AccessSettings({ membership, members, currentSubject, actions, onNavigationLockChange, invitations, deletion }: {
  membership: VisibleMembership;
  members: TeamMembers | undefined;
  currentSubject: string;
  actions: AccessActions;
  onNavigationLockChange?: (locked: boolean) => void;
  invitations?: { kind: "loading" | "error" } | { kind: "ready"; entries: InvitationList; actions: InvitationActions };
  deletion?: TeamDeletion;
}) {
  const action = useSettingsAction(onNavigationLockChange);
  const [adding, setAdding] = useState(false);
  const [subject, setSubject] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [invalid, setInvalid] = useState("");
  const [review, setReview] = useState<{ subject: string; role?: Role; previous: Role }>();
  const [left, setLeft] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const manager = can(membership.role, "member:manage");
  const ownerCount = members?.filter((member) => member.role === "owner").length ?? 0;
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = subject.trim();
    if (!/^user_[a-zA-Z0-9]+$/.test(clean) || clean.length > 160) {
      setInvalid("Enter a known WorkOS user ID beginning with user_, followed by letters or numbers (up to 160 characters).");
      input.current?.focus();
      return;
    }
    if (members?.some((member) => member.subject === clean)) { setInvalid("This user already has access. Use their row to review a role change."); input.current?.focus(); return; }
    if (await action.perform(() => actions.setMember(clean, role), "Team member added.")) { setSubject(""); setRole("viewer"); setAdding(false); }
  }
  if (deleted) return <TextPanel id="deleted-team" title="Empty team deleted"><p role="status">Deletion was confirmed. Previous settings are hidden; team identity and owner-authorized audit history are retained, not erased.</p><a className="button button-secondary" href="/app">Return to workspaces</a></TextPanel>;
  if (left) return <TextPanel id="left-team" title="You left this team"><p role="status">Your membership removal was confirmed. Previous team settings are hidden.</p><a className="button button-secondary" href="/app">Return to workspaces</a></TextPanel>;
  if (action.problem?.denied) return <SettingsFeedback action={action} />;
  return <TextPanel id="access-settings" title="Access settings" description="Known WorkOS accounts and their database-backed roles. Only owners can manage other people's access; members can leave their own team.">
    <div className="settings-toolbar"><p className="supporting">{members ? `${members.length} of 100 member slots used` : "Checking team membership…"}</p>{manager && members && !adding && <button type="button" className="button button-primary" disabled={action.disabled || members.length >= 100} onClick={() => { setAdding(true); requestAnimationFrame(() => input.current?.focus()); }}>Add member</button>}</div>
    {!manager && <p className="settings-permission supporting">Read-only access to team management. Ask a team owner to add users, assign roles, or remove another member. You can leave your own membership below.</p>}
    <SettingsFeedback action={action} />
    {manager && members && invitations && (invitations.kind === "ready" ? <TeamInvitations invitations={invitations.entries} actions={invitations.actions} action={action} teamName={membership.team.name} /> : <section className="invitation-controls" aria-labelledby="team-invitations-unavailable"><h3 id="team-invitations-unavailable">Team invitations</h3><p role={invitations.kind === "error" ? "alert" : "status"} className="supporting">{invitations.kind === "error" ? "Invitations are unavailable. Confirm that the invitation backend update is installed and that you still own this team. Existing member controls remain separate." : "Loading invitation metadata…"}</p></section>)}
    {members === undefined ? <p role="status" aria-busy="true">Loading team access…</p> : <ul className="settings-list" aria-label="Team members">{members.map((member) => <MemberRow key={`${member._id}:${member.role}`} member={member} self={member.subject === currentSubject} manager={manager} disabled={action.disabled} lastOwner={member.role === "owner" && ownerCount < 2} onReview={(next) => setReview({ subject: member.subject, previous: member.role, role: next })} />)}</ul>}
    {adding && manager && members && <form className="settings-form" aria-labelledby="add-member-title" onSubmit={add} noValidate aria-busy={action.pending}>
      <h3 id="add-member-title">Add a known user</h3>
      <p className="supporting">This grants access immediately to the exact WorkOS user ID. It does not send an email invitation or verify the person for you.</p>
      <fieldset disabled={action.disabled}><div className="field"><label htmlFor="member-subject">WorkOS user ID</label><input ref={input} id="member-subject" name="subject" value={subject} maxLength={160} autoComplete="off" spellCheck={false} required aria-invalid={Boolean(invalid)} aria-describedby={`member-subject-hint${invalid ? " member-subject-error" : ""}`} onChange={(event) => { setSubject(event.target.value); setInvalid(""); }} /><p id="member-subject-hint" className="supporting">Use the known user_ ID from your WorkOS directory, not an email or organization ID.</p>{invalid && <p role="alert" id="member-subject-error" className="field-error">{invalid}</p>}</div>
        <div className="field"><label htmlFor="new-member-role">Role for new member</label><Dropdown id="new-member-role" value={role} onValueChange={(value) => setRole(value as Role)} options={roleOptions} disabled={action.disabled} aria-describedby="new-role-description" /><p id="new-role-description" className="supporting">{roleDescription[role]}</p></div>
        <div className="form-actions"><button type="submit" className="button button-primary" disabled={action.disabled}>{action.pending ? "Adding member…" : "Grant access"}</button><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setAdding(false); setSubject(""); setRole("viewer"); setInvalid(""); }}>Cancel</button></div>
      </fieldset>
    </form>}
    <p className="supporting settings-footnote">Keep at least one owner. Convex rechecks your membership and last-owner protection for every change.</p>
    {members?.some(member => member.subject === currentSubject) && actions.leave && <LeaveTeam key={JSON.stringify([membership.team._id, membership.team.name, membership.role, members.map(member => [member._id, member.subject, member.role])])} teamId={membership.team._id} teamName={membership.team.name} lastOwner={membership.role === "owner" && ownerCount < 2} action={action} leave={actions.leave} onLeft={() => setLeft(true)} />}
    {manager && members && deletion && <DeleteTeam key={JSON.stringify([membership.team._id, membership.team.name, membership.role, members.map(member => [member._id, member.subject, member.role]), deletion.kind === "ready" ? deletion.context : deletion.kind])} deletion={deletion} teamId={membership.team._id} teamName={membership.team.name} action={action} onDeleted={() => setDeleted(true)} />}
    {review && <ConfirmSettingsChange title={review.role ? "Change member role?" : "Remove team access?"} confirmLabel={review.role ? "Confirm role change" : "Remove access"} pending={action.pending} onCancel={() => setReview(undefined)} onConfirm={async () => {
      const change = review;
      await action.perform(() => change.role ? actions.setMember(change.subject, change.role) : actions.removeMember(change.subject), change.role ? "Member role updated." : "Team access removed.");
      setReview(undefined);
    }}><p>Team: <strong>{membership.team.name}</strong></p><code>{review.subject}</code><p>{review.role ? <>Role: <strong>{review.previous}</strong> to <strong>{review.role}</strong>. {roleDescription[review.role]}</> : "This user will lose access to this team's records and future authorized operations. This does not guarantee immediate termination of an already-running external browser."}</p>{review.subject === currentSubject && <p className="confirmation-warning">You are changing your own access.{!review.role ? " This team will disappear from your workspace." : review.role !== "owner" ? " You will no longer be able to manage membership." : ""}</p>}</ConfirmSettingsChange>}
  </TextPanel>;
}

function MemberRow({ member, self, manager, disabled, lastOwner, onReview }: {
  member: TeamMembers[number]; self: boolean; manager: boolean; disabled: boolean; lastOwner: boolean; onReview: (role?: Role) => void;
}) {
  const [draft, setDraft] = useState<Role>(member.role);
  return <li className="settings-row">
    <div className="settings-row-content"><code>{member.subject}</code><p className="supporting"><span className="role-label">{member.role}</span>{self && " · You"}{lastOwner && " · Last owner"}</p>{lastOwner && manager && <p className="supporting">Add another owner before changing this access.</p>}</div>
    {manager ? <div className="settings-row-actions"><div className="field role-field"><label htmlFor={`role-${member._id}`}>Role<span className="sr-only"> for {member.subject}</span></label><Dropdown id={`role-${member._id}`} value={draft} onValueChange={(value) => setDraft(value as Role)} options={roleOptions} disabled={disabled || lastOwner} /></div><button type="button" className="button button-secondary" aria-label={`Review role for ${member.subject}`} disabled={disabled || lastOwner || draft === member.role} onClick={() => onReview(draft)}>Review role</button><button type="button" className="button button-danger-outline" aria-label={`Remove ${member.subject}`} disabled={disabled || lastOwner} onClick={() => onReview()}>Remove</button></div> : <span className="role-badge">{member.role}</span>}
  </li>;
}
