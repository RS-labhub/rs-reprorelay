"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { VisibleMembership } from "./types";

export const profileDisclosure = "Opening a workspace shares your account name with team members and your verified email with owners.";

export function ProfileVisit({ membership, subject, selectedByUser, children }: {
  membership: VisibleMembership; subject: string; selectedByUser: boolean; children: ReactNode;
}) {
  const teamId = membership.team._id;
  const roster = useQuery_experimental({ query: api.teams.members, args: { teamId }, throwOnError: false });
  const own = roster.status === "success" && roster.data.find(row => row.teamId === teamId && row.subject === subject);
  const membershipId = own && !own.joinedVia && !own.profileConfirmed ? own._id : undefined;
  const [opened, setOpened] = useState(selectedByUser);
  const [failed, setFailed] = useState(false);
  const attempted = useRef(false);
  const confirm = useMutation(api.teams.confirmProfile);

  useEffect(() => {
    if (!opened || !membershipId || attempted.current) return;
    attempted.current = true;
    void confirm({ teamId, membershipId }).catch(() => setFailed(true));
  }, [opened, membershipId, teamId, confirm]);

  // A link supplied by someone else cannot establish a first visit by itself.
  if (!opened && roster.status === "pending") return <p role="status">Checking membership…</p>;
  if (!opened && membershipId) return <section className="workspace-message">
    <p>{profileDisclosure}</p>
    <button className="button button-primary" type="button" onClick={() => setOpened(true)}>Open workspace</button>
  </section>;
  return <>
    {(roster.status === "error" || (failed && membershipId)) && <p role="alert" className="supporting">We could not confirm profile sharing. Reopen the workspace to check your membership.</p>}
    {children}
  </>;
}
