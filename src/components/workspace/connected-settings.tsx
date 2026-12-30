"use client";

import { Component, type ReactNode } from "react";
import { useMutation, useQuery, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { AccessSettings } from "./access-settings";
import { TargetSettings } from "./target-settings";
import type { SettingsSection, VisibleMembership } from "./types";

type Props = { membership: VisibleMembership; section: SettingsSection; currentSubject: string; onNavigationLockChange: (locked: boolean) => void };

class SettingsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <section className="workspace-message" role="alert"><h2>Team settings unavailable</h2><p>Your current access or the team data could not be confirmed. Previous settings are hidden.</p><a className="button button-secondary" href="/app">Reload workspace</a></section> : this.props.children; }
}

export function ConnectedSettings(props: Props) {
  return <SettingsBoundary key={`${props.membership.team._id}:${props.membership.role}:${props.section}:${props.currentSubject}`}><SettingsData {...props} /></SettingsBoundary>;
}

function SettingsData({ membership, section, currentSubject, onNavigationLockChange }: Props) {
  const teamId = membership.team._id;
  const members = useQuery(api.teams.members, section === "access" ? { teamId } : "skip");
  const targets = useQuery(api.targets.list, section === "targets" ? { teamId } : "skip");
  const setMember = useMutation(api.teams.setMember);
  const removeMember = useMutation(api.teams.removeMember);
  const leave = useMutation(api.teams.leave);
  const deleteEmpty = useMutation(api.teams.deleteEmpty);
  const deletion = useQuery_experimental({ query: api.teams.deletionContext, args: section === "access" && membership.role === "owner" ? { teamId } : "skip", throwOnError: false });
  const register = useMutation(api.targets.register);
  const setEnabled = useMutation(api.targets.setEnabled);
  const invitations = useQuery_experimental({ query: api.invitations.list, args: section === "access" && membership.role === "owner" ? { teamId } : "skip", throwOnError: false });
  const createInvitation = useMutation(api.invitations.create);
  const revokeInvitation = useMutation(api.invitations.revoke);
  return section === "access" ? <AccessSettings membership={membership} members={members} currentSubject={currentSubject} onNavigationLockChange={onNavigationLockChange} deletion={deletion.status === "success" ? { kind: "ready", context: deletion.data, remove: input => deleteEmpty({ teamId, ...input }) } : { kind: deletion.status === "error" ? "error" : "loading" }} invitations={invitations.status === "success" ? { kind: "ready", entries: invitations.data, actions: { create: input => createInvitation({ teamId, ...input }), revoke: invitationId => revokeInvitation({ teamId, invitationId }) } } : { kind: invitations.status === "error" ? "error" : "loading" }} actions={{ setMember: (subject, role) => setMember({ teamId, subject, role }), removeMember: (subject) => removeMember({ teamId, subject }), leave: input => leave({ teamId, ...input }) }} /> : <TargetSettings membership={membership} targets={targets} onNavigationLockChange={onNavigationLockChange} actions={{ register: (input) => register({ teamId, ...input }), setEnabled: (targetId, enabled) => setEnabled({ targetId, enabled }) }} />;
}
