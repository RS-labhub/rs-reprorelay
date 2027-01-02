"use client";

import { Component, useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import { useMutation, useQuery, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { AccessSettings } from "./access-settings";
import { TargetSettings } from "./target-settings";
import { TeamActions } from "./team-actions";
import { ConnectedBilling } from "./connected-billing";
import type { SettingsSection, VisibleMembership } from "./types";

type Props = { membership: VisibleMembership; section: SettingsSection; currentSubject: string; account?: { name: string; email?: string }; onNavigationLockChange: (locked: boolean) => void };

type Profile = { name?: string; email?: string; issue?: string };
async function loadMemberProfile(teamId: string, membershipId: string, owner: boolean, signal: AbortSignal): Promise<Profile> {
  const response = await fetch("/api/workspace/member-profile", {
    method: "POST", cache: "no-store", redirect: "error", credentials: "same-origin",
    headers: { "x-team-id": teamId, "x-membership-id": membershipId, "x-profile-scope": owner ? "contact" : "name" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (response.status === 403) return { issue: "Profile unavailable. A directly added member must open this workspace first." };
  if (response.status === 502 || response.status === 503) return { issue: "We couldn’t load this profile. Reopen Access settings to try again." };
  if (!response.ok) throw new Error("PROFILE_UNAVAILABLE");
  return z.object({ membershipId: z.literal(membershipId), name: z.string().max(120).optional(), email: z.string().email().optional() }).strict().parse(await response.json());
}

function useTeamProfiles(teamId: string, owner: boolean, ids: string[], confirmed: string[]) {
  const [revision, setRevision] = useState(0);
  const active = ids.length > 0;
  useEffect(() => {
    if (!active) return;
    let lastRefresh = 0;
    function refresh() {
      if (document.hidden || Date.now() - lastRefresh < 30000) return;
      lastRefresh = Date.now();
      setRevision(value => value + 1);
    }
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active]);
  const scope = JSON.stringify({ ids, revision, confirmed });
  const [data, setData] = useState<{ scope: string; profiles: Map<string, Profile> }>();
  useEffect(() => {
    const queue: string[] = JSON.parse(scope).ids;
    const controller = new AbortController();
    async function next() {
      while (queue.length && !controller.signal.aborted) {
        const id = queue.shift()!;
        const profile = await loadMemberProfile(teamId, id, owner, controller.signal).catch(() => ({ issue: "Profile request failed. Reopen Access settings to try again." }));
        if (controller.signal.aborted) continue;
        setData(previous => ({ scope, profiles: new Map(previous?.scope === scope ? previous.profiles : []).set(id, profile) }));
      }
    }
    // Limit parallel reads and abandon the batch when the roster or session changes.
    for (let i = 0; i < 3; i++) void next();
    return () => controller.abort();
  }, [scope, teamId, owner]);
  return data?.scope === scope ? data.profiles : undefined;
}

class SettingsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <section className="workspace-message" role="alert"><h2>Team settings unavailable</h2><p>Your current access or the team data could not be confirmed. Previous settings are hidden.</p><a className="button button-secondary" href="/app">Reload workspace</a></section> : this.props.children; }
}

export function ConnectedTeamActions(props: Omit<Props, "section">) {
  return <SettingsBoundary key={`${props.membership.team._id}:${props.membership.role}:${props.currentSubject}`}><TeamActions {...props} /></SettingsBoundary>;
}

export function ConnectedSettings(props: Props) {
  return <SettingsBoundary key={`${props.membership.team._id}:${props.membership.role}:${props.section}:${props.currentSubject}`}>{props.section === "billing" ? <ConnectedBilling membership={props.membership} /> : <SettingsData {...props} />}</SettingsBoundary>;
}

function SettingsData({ membership, section, currentSubject, account, onNavigationLockChange }: Props) {
  const teamId = membership.team._id;
  const roster = useQuery(api.teams.members, section === "access" ? { teamId } : "skip");
  const owner = membership.role === "owner";
  const requested = roster?.filter(member => member.teamId === teamId).map(member => member._id) ?? [];
  const confirmed = roster?.filter(member => member.profileConfirmed).map(member => member._id) ?? [];
  const profiles = useTeamProfiles(teamId, owner, requested, confirmed);
  const members = roster?.map(member => {
    const self = member.subject === currentSubject ? account : undefined;
    const profile = profiles?.get(member._id);
    const name = profile && !profile.issue ? profile.name : (self?.name === "Your account" ? undefined : self?.name) ?? member.name;
    const profileMessage = !profile ? "Loading profile…" : profile.issue ?? "No display name available.";
    const email = profile ? profile.email : self?.email;
    return { ...member, name, profileMessage, email: owner ? email : undefined };
  });
  const targets = useQuery(api.targets.list, section === "targets" ? { teamId } : "skip");
  const setMember = useMutation(api.teams.setMember);
  const removeMember = useMutation(api.teams.removeMember);
  const register = useMutation(api.targets.register);
  const setEnabled = useMutation(api.targets.setEnabled);
  const invitations = useQuery_experimental({ query: api.invitations.list, args: section === "access" && membership.role === "owner" ? { teamId } : "skip", throwOnError: false });
  const legacy = invitations.status === "success" && invitations.data.some(invite => !invite.issuedBy);
  const history = useQuery_experimental({ query: api.teams.events, args: section === "access" && membership.role === "owner" && legacy ? { teamId } : "skip", throwOnError: false });
  const events = history.status === "success" ? history.data.filter(event => event.teamId === teamId) : [];
  const entries = invitations.status === "success" ? invitations.data.map(invite => {
    if (invite.issuedBy) return invite;
    const related = events.filter(event => event.entityId === invite.invitationId);
    const issuedBy = related.find(event => event.kind === "invitation.created")?.actor;
    const accepted = related.find(event => event.kind === "invitation.accepted")?.actor;
    // Old deployments omitted the creator and recipient. Never infer them from the current owner.
    return { ...invite, issuedBy: issuedBy ?? invite.issuedBy, joined: accepted ? [accepted] : invite.joined, maxUses: 1 };
  }) : undefined;
  const createInvitation = useMutation(api.invitations.create);
  const removeUnused = useMutation(api.invitations.removeUnused);
  const revokeInvitation = useMutation(api.invitations.revoke);
  if (section === "targets") return <TargetSettings membership={membership} targets={targets} onNavigationLockChange={onNavigationLockChange} actions={{ register: (input) => register({ teamId, ...input }), setEnabled: (targetId, enabled) => setEnabled({ targetId, enabled }) }} />;
  return <AccessSettings membership={membership} members={members} currentSubject={currentSubject} onNavigationLockChange={onNavigationLockChange}
    invitations={entries ? { kind: "ready", entries, actions: {
      create: input => createInvitation({ teamId, ...input }),
      revoke: invitationId => revokeInvitation({ teamId, invitationId }),
      removeUnused: invitationId => removeUnused({ teamId, invitationId, reviewed: true }),
    } } : { kind: invitations.status === "error" ? "error" : "loading" }}
    actions={{
      setMember: (subject, role) => setMember({ teamId, subject, role }), removeMember: (subject) => removeMember({ teamId, subject }),
    }} />;
}
