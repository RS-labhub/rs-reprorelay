// Test-only Convex transport for the shipped settings adapter. No real backend or authentication.
import { useState } from "react";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { ConvexProvider, useQuery, type ConvexReactClient } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ConnectedSettings } from "../../src/components/workspace/connected-settings";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import type { Role } from "../../src/lib/domain/permissions";
import type { TeamMembers, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";

const teamId = "synthetic_departure_team" as Id<"teams">;
const otherTeamId = "synthetic_remaining_team" as Id<"teams">;
const teamName = "Departure engineering";
const empty: never[] = [];

function ConnectedWorkspace({ override }: { override?: WorkspaceState }) {
  const memberships = useQuery(api.teams.mine, {});
  return <WorkspaceScreen currentSubject="user_departing" key={override?.kind ?? "ready"} state={override ?? (memberships ? { kind: "ready", memberships } : { kind: "loading" })} accountName="Synthetic member" renderSettings={(membership, section, onNavigationLockChange) => section === "access" || section === "targets" ? <ConnectedSettings membership={membership} section={section} currentSubject="user_departing" onNavigationLockChange={onNavigationLockChange} /> : null} />;
}

export function TeamLeaveFixture({ scenario }: { scenario: string }) {
  const [override, setOverride] = useState<WorkspaceState>();
  const [writes, setWrites] = useState(0);
  const [settled, setSettled] = useState(0);
  const [lastRequest, setLastRequest] = useState("");
  const [transport] = useState(() => {
    const role: Role = scenario === "leave-viewer" ? "viewer" : scenario === "leave-admin" ? "admin" : scenario.includes("owner") ? "owner" : "developer";
    let memberships: VisibleMembership[] = [
      { team: { _id: teamId, _creationTime: 1, name: teamName, createdBy: "user_remaining" }, role },
      { team: { _id: otherTeamId, _creationTime: 1, name: "Remaining workspace", createdBy: "user_departing" }, role: "owner" },
    ];
    let members: TeamMembers = [
      { _id: "synthetic_departing_member" as Id<"memberships">, _creationTime: 1, teamId, subject: "user_departing", role, profileConfirmed: true },
      { _id: "synthetic_remaining_member" as Id<"memberships">, _creationTime: 1, teamId, subject: "user_remaining", role: scenario === "leave-last-owner" ? "viewer" : "owner" },
    ];
    let queryState = scenario === "leave-loading" ? "loading" : "ready";
    let release: (() => void) | undefined;
    let count = 0;
    const listeners = new Set<() => void>();
    const deletionContext = { teamId, teamName, blockers: ["members"], canDelete: false };
    const notify = () => { for (const listener of listeners) listener(); };
    const remove = () => { memberships = memberships.filter(item => item.team._id !== teamId); notify(); };
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0]) => ({
        localQueryResult: () => {
          switch (getFunctionName(query)) {
            case "teams:mine": return memberships;
            case "teams:members":
              if (queryState === "error") throw new Error("Synthetic raw provider detail");
              return queryState === "loading" ? undefined : members;
            case "invitations:list": return empty;
            case "teams:deletionContext": return deletionContext;
            case "targets:list": return empty;
            default: throw new Error("Unexpected synthetic query");
          }
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        journal: () => undefined,
      }),
      mutation: async (mutation: Parameters<typeof getFunctionName>[0], args: unknown) => {
        count++; setWrites(count); setLastRequest(JSON.stringify({ function: getFunctionName(mutation), args }));
        try {
        if (getFunctionName(mutation) !== "teams:leave") throw new Error("Unexpected synthetic mutation");
        if (scenario.includes("pending")) await new Promise<void>(resolve => { release = resolve; });
        if (scenario === "leave-uncertain") throw new Error("Synthetic raw provider detail");
        if (scenario === "leave-denied") throw new ConvexError("FORBIDDEN");
        if (scenario === "leave-unauthenticated") throw new ConvexError("UNAUTHENTICATED");
        if (scenario === "leave-missing") throw new Error("Could not find public function teams:leave. Synthetic raw provider detail");
        if (scenario === "leave-stale-owner") throw new ConvexError("LAST_OWNER");
        if (scenario === "leave-team-changed") throw new ConvexError("TEAM_CHANGED");
        if (scenario !== "leave-delayed-reactivity") remove();
        return null;
        } finally { setSettled(value => value + 1); }
      },
    } as unknown as ConvexReactClient;
    return {
      client, remove, resolve: () => release?.(),
      query: (next: string) => { queryState = next; notify(); },
      rename: () => { memberships = memberships.map(item => item.team._id === teamId ? { ...item, team: { ...item.team, name: "Renamed departure team" } } : item); notify(); },
      demote: () => { memberships = memberships.map(item => item.team._id === teamId ? { ...item, role: "viewer" } : item); members = members.map(item => item.subject === "user_departing" ? { ...item, role: "viewer" } : item); notify(); },
      removeCoowner: () => { members = members.filter(item => item.subject !== "user_remaining"); notify(); },
    };
  });
  return <>
    <p className="supporting">Synthetic Leave team fixture. Mock memberships and transport only, no real sign-in or backend changes.</p>
    <ConvexProvider client={transport.client}><ConnectedWorkspace override={override} /></ConvexProvider>
    <aside aria-label="Synthetic departure controls">
      <output aria-label="Departure requests">{writes}</output><output aria-label="Settled departure requests">{settled}</output><output aria-label="Last departure request" hidden>{lastRequest}</output>
      <button onClick={transport.resolve}>Resolve departure</button>
      <button onClick={transport.remove}>Remove departure membership</button>
      <button onClick={transport.demote}>Change departure role</button>
      <button onClick={transport.rename}>Rename departure team</button>
      <button onClick={transport.removeCoowner}>Remove remaining owner</button>
      <button onClick={() => transport.query("loading")}>Load departure roster</button>
      <button onClick={() => transport.query("error")}>Deny departure roster</button>
      <button onClick={() => setOverride({ kind: "signed_out" })}>Lose departure session</button>
      <button onClick={() => setOverride({ kind: "unavailable" })}>Lose departure connection</button>
    </aside>
  </>;
}
