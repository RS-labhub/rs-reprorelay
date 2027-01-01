"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Role } from "@/lib/domain/permissions";
import { can, roles } from "@/lib/domain/permissions";
import { Icon } from "@/components/ui/icon";
import { useCopyFeedback } from "./use-copy-feedback";
import { Dropdown } from "@/components/ui/dropdown";
import { TextPanel } from "@/components/ui/text-panel";
import type { TeamMembers, VisibleMembership } from "./types";
import { ConfirmSettingsChange, SettingsFeedback, useSettingsAction } from "./settings-feedback";
import { TeamInvitations, type InvitationActions, type InvitationList } from "./team-invitations";

export type AccessActions = {
  setMember: (subject: string, role: Role) => Promise<unknown>;
  removeMember: (subject: string) => Promise<unknown>;
};
const roleOptions = roles.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
const roleDescription: Record<Role, string> = {
  owner: "Full team access, including changing membership and granting owner access.",
  admin: "Register targets, independently approve runs, and review proposals. Cannot manage membership.",
  developer: "Submit reports and execute independently approved runs. Cannot approve runs or change access.",
  viewer: "Read team records only. Cannot submit, approve, or execute runs.",
};

type DisplayMember = TeamMembers[number] & { profileMessage?: string };

export function AccessSettings({ membership, members, currentSubject, actions, onNavigationLockChange, invitations }: {
  membership: VisibleMembership;
  members: DisplayMember[] | undefined;
  currentSubject: string;
  actions: AccessActions;
  onNavigationLockChange?: (locked: boolean) => void;
  invitations?: { kind: "loading" | "error" } | { kind: "ready"; entries: InvitationList; actions: InvitationActions };
}) {
  const action = useSettingsAction(onNavigationLockChange);
  const [adding, setAdding] = useState(false);
  const [subject, setSubject] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [invalid, setInvalid] = useState("");
  const [review, setReview] = useState<{ id: string; subject: string; label: string; role?: Role; previous: Role }>();
  const input = useRef<HTMLInputElement>(null);
  const manager = can(membership.role, "member:manage");
  const [view, setView] = useState<"invites" | "members">("invites");
  const showInvitations = manager && members && invitations && view === "invites";
  const names = new Map<string, string>();
  members?.forEach((member, index) => {
    const name = member.name?.trim();
    const number = `Member ${index + 1}`;
    const duplicate = name && members.some(other => other._id !== member._id && other.name?.trim() === name);
    names.set(member.subject, name ? duplicate ? `${name} (${number})` : name : number);
  });
  const reviewedMember = manager && review && members?.find(member => member._id === review.id && member.subject === review.subject && member.role === review.previous && names.get(member.subject) === review.label);
  if (review && !reviewedMember) setReview(undefined);
  const issuer = new Map<string, string>();
  if (manager && invitations?.kind === "ready") {
    for (const invite of invitations.entries) {
      for (const subject of invite.joined ?? []) {
        if (!issuer.has(subject)) issuer.set(subject, invite.issuedBy);
      }
    }
  }
  const ownerCount = members?.filter((member) => member.role === "owner").length ?? 0;
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manager || !members || members.length >= 100 || action.disabled) return;
    const clean = subject.trim();
    if (!/^user_[a-zA-Z0-9]+$/.test(clean) || clean.length > 160) {
      setInvalid("Enter a known WorkOS user ID beginning with user_, followed by letters or numbers (up to 160 characters).");
      input.current?.focus();
      return;
    }
    if (members?.some((member) => member.subject === clean)) { setInvalid("This user already has access. Use their row to review a role change."); input.current?.focus(); return; }
    if (await action.perform(() => actions.setMember(clean, role), "Team member added.")) { setSubject(""); setRole("viewer"); setAdding(false); }
  }
  if (action.problem?.denied) return <SettingsFeedback action={action} />;
  return <TextPanel id="access-settings" title="Team access" description="Only owners can invite people or change member roles.">
    {!manager && <p className="settings-permission supporting">You can view team members here. Ask an owner to change access. To leave the team, open Overview.</p>}
    {manager && invitations && <div className="access-switch" role="group" aria-label="Access view">
      <button type="button" disabled={action.disabled} aria-pressed={view === "invites"} onClick={() => setView("invites")}>Invites{invitations.kind === "ready" && <span aria-hidden="true">{invitations.entries.length}</span>}</button>
      <button type="button" disabled={action.disabled} aria-pressed={view === "members"} onClick={() => setView("members")}>Members{members && <span aria-hidden="true">{members.length}</span>}</button>
    </div>}
    <SettingsFeedback action={action} />
    {showInvitations && (invitations.kind === "ready" ? <TeamInvitations names={names} invitations={invitations.entries} actions={invitations.actions} action={action} teamName={membership.team.name} /> : <section className="invitation-controls" aria-labelledby="team-invitations-heading"><h3 tabIndex={-1} id="team-invitations-heading">Team invitations</h3><p role={invitations.kind === "error" ? "alert" : "status"} className="supporting">{invitations.kind === "error" ? "We couldn’t load invitations. Check your connection and reopen Access settings. You can still view the roster under Members." : "Loading invitations…"}</p></section>)}
    {!showInvitations && <>
    <h3>Members</h3>
    <div className="settings-toolbar"><p className="supporting">{members ? `${members.length} of 100 member slots used` : "Loading members…"}</p>{manager && members && !adding && <button type="button" className="button button-primary" disabled={action.disabled} onClick={() => { setAdding(true); requestAnimationFrame(() => input.current?.focus()); }}>{members.length >= 100 ? "Check member IDs" : "Add member"}</button>}</div>
    {manager && members && !adding && <p className="supporting">{members.length >= 100 ? "This team is full. Check member IDs before removing anyone." : "Use Add member to grant access by ID or check an existing member’s ID."}</p>}
    {members === undefined ? <p role="status" aria-busy="true">Loading team access…</p> : <ul className="settings-list" aria-label="Team members">{members.map(member => {
      const invitedBy = member.invitedBy ?? issuer.get(member.subject);
      const label = names.get(member.subject)!;
      return <MemberRow key={`${member._id}:${member.role}:${issuer.has(member.subject)}`} member={member} label={label}
        creator={member.subject === membership.team.createdBy} invitedBy={invitedBy && (names.get(invitedBy) ?? "a former member")}
        self={member.subject === currentSubject} manager={manager} disabled={action.disabled} lastOwner={member.role === "owner" && ownerCount < 2}
        onReview={(next) => setReview({ id: member._id, subject: member.subject, label, previous: member.role, role: next })} />;
    })}</ul>}
    {adding && manager && members && <form className="settings-form" aria-labelledby="add-member-title" onSubmit={add} noValidate aria-busy={action.pending}>
      <h3 id="add-member-title">{members.length >= 100 ? "Member IDs" : "Add member by ID (advanced)"}</h3>
      {members.length >= 100 ? <p className="supporting">This team has reached the 100-member limit.</p> : <p className="supporting">This grants access immediately to the exact WorkOS user ID. It does not send an email invitation or verify the person for you.</p>}
      <fieldset disabled={action.disabled || members.length >= 100}><div className="field"><label htmlFor="member-subject">WorkOS user ID</label><input ref={input} id="member-subject" name="subject" value={subject} maxLength={160} autoComplete="off" spellCheck={false} required aria-invalid={Boolean(invalid)} aria-describedby={`member-subject-hint${invalid ? " member-subject-error" : ""}`} onChange={(event) => { setSubject(event.target.value); setInvalid(""); }} /><p id="member-subject-hint" className="supporting">Use the known user_ ID from your WorkOS directory, not an email or organization ID.</p>{invalid && <p role="alert" id="member-subject-error" className="field-error">{invalid}</p>}</div>
        <div className="field"><label htmlFor="new-member-role">Role for new member</label><Dropdown id="new-member-role" value={role} onValueChange={(value) => setRole(value as Role)} options={roleOptions} disabled={action.disabled} aria-describedby="new-role-description" /><p id="new-role-description" className="supporting">{roleDescription[role]}</p></div>
      </fieldset>
      <div className="form-actions"><button type="submit" className="button button-primary" disabled={action.disabled || members.length >= 100}>{action.pending ? "Adding member…" : "Grant access"}</button><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setAdding(false); setSubject(""); setRole("viewer"); setInvalid(""); }}>Cancel</button></div>
      <details><summary>Check existing member IDs</summary><p className="supporting">Member numbers reflect the current list order. Check the account ID before changing access if you’re unsure who a member is.</p><ul>{members.map(member => <li key={member._id}>{names.get(member.subject)}<CopyMemberValue label="user ID" value={member.subject} /></li>)}</ul></details>
    </form>}
    <p className="supporting settings-footnote">Every team needs at least one owner. Make someone else an owner before removing the last owner or changing their role.</p>
    </>}
    {review && reviewedMember && <ConfirmSettingsChange title={review.role ? "Change member role?" : "Remove team access?"} confirmLabel={review.role ? "Confirm role change" : "Remove access"} pending={action.pending} onCancel={() => setReview(undefined)} onConfirm={async () => {
      const change = review;
      await action.perform(() => change.role ? actions.setMember(change.subject, change.role) : actions.removeMember(change.subject), change.role ? "Member role updated." : "Team access removed.");
      setReview(undefined);
    }}><p>Team: <strong>{membership.team.name}</strong></p><p>Member: <strong>{review.label}</strong>{reviewedMember.email && ` (${reviewedMember.email})`}</p><p>{review.role ? <>Role: <strong>{review.previous}</strong> to <strong>{review.role}</strong>. {roleDescription[review.role]}</> : "This person will lose access to the team and its records. A browser session already in progress may continue."}</p>{review.subject === currentSubject && <p className="confirmation-warning">You are changing your own access.{!review.role ? " This team will disappear from your workspace." : review.role !== "owner" ? " You will no longer be able to manage membership." : ""}</p>}</ConfirmSettingsChange>}
  </TextPanel>;
}

function MemberRow({ member, label, creator, invitedBy, self, manager, disabled, lastOwner, onReview }: {
  member: DisplayMember; label: string; creator: boolean; invitedBy?: string; self: boolean; manager: boolean; disabled: boolean; lastOwner: boolean; onReview: (role?: Role) => void;
}) {
  const [draft, setDraft] = useState<Role>(member.role);
  const email = member.email;
  return <li className="settings-row">
    <div className="settings-row-content member-profile">
      <div className="member-heading"><strong>{label}</strong>{self && <span className="supporting">(You)</span>}{lastOwner && <span className="role-badge">Last owner</span>}</div>
      {!member.name && member.profileMessage && <p className="supporting">{member.profileMessage}</p>}
      <span className="role-label">{member.role}</span>
      {manager && email && <CopyMemberValue key={email} label="email" value={email} />}
      {(invitedBy || creator) && <p className="supporting">{invitedBy ? `Invited by ${invitedBy}` : "Team creator"}</p>}
      {lastOwner && manager && <p className="supporting">Add another owner before changing this access.</p>}
    </div>
    {manager && <div className="settings-row-actions"><div className="field role-field"><label htmlFor={`role-${member._id}`}>Role<span className="sr-only"> for {label}</span></label><Dropdown id={`role-${member._id}`} value={draft} onValueChange={(value) => setDraft(value as Role)} options={roleOptions} disabled={disabled || lastOwner} /></div><button type="button" className="button button-secondary" aria-label={`Review role for ${label}`} disabled={disabled || lastOwner || draft === member.role} onClick={() => onReview(draft)}>Review role</button><button type="button" className="button button-danger-outline" aria-label={`Remove ${label}`} disabled={disabled || lastOwner} onClick={() => onReview()}>Remove</button></div>}
  </li>;
}

function CopyMemberValue({ label, value }: { label: string; value: string }) {
  const { copy, copied, failed } = useCopyFeedback();
  return <div className={label === "user ID" ? "member-id" : undefined}>
    <button type="button" className="copy-value" aria-label={`Copy ${label}: ${value}`} data-copied={Boolean(copied)} onClick={() => copy(value, "value")}><span>{value}</span><Icon name={copied ? "check" : "copy"} /></button>
    <span className={failed ? "supporting" : "sr-only"} role="status">{failed ? "Select the value to copy it manually." : copied ? `Copied ${label}.` : ""}</span>
  </div>;
}
