"use client";

import { useState } from "react";
import { useMutation, useQuery, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { TextPanel } from "@/components/ui/text-panel";
import { DeleteTeam, type TeamDeletion } from "./delete-team";
import { LeaveTeam } from "./leave-team";
import { SettingsFeedback, useSettingsAction } from "./settings-feedback";
import type { VisibleMembership } from "./types";

export function TeamActions({ membership, currentSubject, onNavigationLockChange }: {
  membership: VisibleMembership;
  currentSubject: string;
  onNavigationLockChange: (locked: boolean) => void;
}) {
  const { team: { _id: teamId, name: teamName }, role } = membership;
  const members = useQuery(api.teams.members, { teamId });
  const eligibility = useQuery_experimental({ query: api.teams.deletionContext, args: role === "owner" ? { teamId } : "skip", throwOnError: false });
  const leave = useMutation(api.teams.leave);
  const deleteEmpty = useMutation(api.teams.deleteEmpty);
  const action = useSettingsAction(onNavigationLockChange);
  const [closed, setClosed] = useState<"left" | "deleted">();
  if (closed) return <TextPanel id="team-closed" title={closed === "left" ? "You left this team" : "Empty team deleted"}>
    <p role="status">{closed === "left" ? "Your membership was removed." : "Team identity and owner-authorized audit history are retained."}</p>
    <a className="button button-secondary" href="/app">Return to workspaces</a>
  </TextPanel>;
  if (action.problem?.denied) return <SettingsFeedback action={action} />;
  if (!members) return <p role="status">Loading team access…</p>;
  if (!members.some(member => member.subject === currentSubject && member.role === role)) return null;
  const lastOwner = role === "owner" && !members.some(member => member.subject !== currentSubject && member.role === "owner");
  const revision = JSON.stringify([teamId, teamName, role, members.map(member => [member._id, member.subject, member.role])]);
  const deletion: TeamDeletion = eligibility.status === "success"
    ? { kind: "ready", context: eligibility.data, remove: input => deleteEmpty({ teamId, ...input }) }
    : { kind: eligibility.status === "error" ? "error" : "loading" };
  return <TextPanel id="team-actions-heading" title="Team actions" className="team-actions">
    <SettingsFeedback action={action} />
    <LeaveTeam key={revision} teamId={teamId} teamName={teamName} lastOwner={lastOwner} action={action} leave={input => leave({ teamId, ...input })} onLeft={() => setClosed("left")} />
    {role === "owner" && <DeleteTeam key={JSON.stringify([revision, deletion.kind === "ready" ? deletion.context : deletion.kind])} deletion={deletion} teamId={teamId} teamName={teamName} action={action} onDeleted={() => setClosed("deleted")} />}
  </TextPanel>;
}
