// Synthetic transport only. No real sign-in, backend connection or deletion.
import { useState } from "react";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { ConvexProvider, useQuery, type ConvexReactClient } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { Role } from "../../src/lib/domain/permissions";
import { ConnectedSettings } from "../../src/components/workspace/connected-settings";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import type { DeletionContext } from "../../src/components/workspace/delete-team";
import type { TeamMembers, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";

const teamId = "synthetic_empty_deletion_team" as Id<"teams">;
const empty: never[] = [];
function ConnectedWorkspace({ override }: { override?: WorkspaceState }) {
  const memberships = useQuery(api.teams.mine, {});
  return <WorkspaceScreen currentSubject="user_deleting" key={override?.kind ?? "ready"} accountName="Synthetic deleting owner" state={override ?? (memberships ? { kind: "ready", memberships } : { kind: "loading" })} renderSettings={(membership, section, onNavigationLockChange) => section === "access" || section === "targets" ? <ConnectedSettings account={{ name: "Robin Example", email: "robin@example.test" }} membership={membership} section={section} currentSubject="user_deleting" onNavigationLockChange={onNavigationLockChange} /> : null} />;
}
export function TeamDeleteFixture({ scenario }: { scenario: string }) {
  const teamName = scenario === "delete-long-name" ? "Engineering".repeat(7) + " UI" : "Empty engineering";
  const [override, setOverride] = useState<WorkspaceState>();
  const [confirmations, setConfirmations] = useState(0);
  const [writes, setWrites] = useState(0), [settled, setSettled] = useState(0), [last, setLast] = useState("");
  const [transport] = useState(() => {
    const role: Role = scenario === "delete-viewer" ? "viewer" : scenario === "delete-developer" ? "developer" : scenario === "delete-admin" ? "admin" : "owner";
    let memberships: VisibleMembership[] = [{ team: { _id: teamId, _creationTime: 1, name: teamName, createdBy: "user_deleting" }, role }, { team: { _id: "synthetic_kept_team" as Id<"teams">, _creationTime: 1, name: "Kept workspace", createdBy: "user_deleting" }, role: "owner" }];
    let members: TeamMembers = [{ _id: "synthetic_deleting_owner" as Id<"memberships">, _creationTime: 1, teamId, subject: "user_deleting", role }];
    if (scenario.startsWith("delete-developer")) memberships[0].team.createdBy = "user_owner";
    const legacy = scenario === "delete-legacy";
    if (legacy) members.push({ _id: "synthetic_guest" as Id<"memberships">, _creationTime: 2, teamId, subject: "user_guest", role: "viewer" });
    const legacyInvites = Array.from({ length: 6 }, (_, index) => ({ invitationId: `legacy_${index}`, role: "viewer", createdAt: 1, expiresAt: 2, state: index === 0 ? "accepted" : "revoked" }));
    const history = [
      { teamId: "wrong_team", kind: "invitation.created", actor: "user_elsewhere", entityId: "legacy_0" },
      { teamId, kind: "invitation.created", actor: "user_deleting", entityId: "legacy_0" },
      { teamId, kind: "invitation.accepted", actor: "user_guest", entityId: "legacy_0" },
    ];
    const failure = new Error("Synthetic raw provider deletion details");
    const makeContext = (name = teamName, blockers: DeletionContext["blockers"] = []): DeletionContext => ({ teamId, teamName: name, blockers, canDelete: blockers.length === 0 });
    let context: DeletionContext | Error | undefined = scenario === "delete-loading" ? undefined : scenario === "delete-query-error" ? failure : makeContext(teamName, scenario === "delete-blocked" ? ["members", "targets", "reports", "runs", "evidence", "proposals", "invitations"] : []);
    let rosterError = false;
    let release: (() => void) | undefined;
    let count = 0;
    const listeners = new Set<() => void>();
    const notify = () => { for (const listener of listeners) listener(); };
    const remove = () => { memberships = memberships.filter(item => item.team._id !== teamId); notify(); };
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0]) => ({
        localQueryResult: () => {
          switch (getFunctionName(query)) {
            case "teams:mine": return memberships;
            case "teams:members": if (rosterError) throw failure; return members;
            case "teams:deletionContext": if (context instanceof Error) throw context; return context;
            case "invitations:list": return legacy ? legacyInvites : empty;
            case "teams:events": return history;
            case "targets:list": return empty;
            default: throw new Error("Unexpected synthetic query");
          }
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, journal: () => undefined,
      }),
      mutation: async (mutation: Parameters<typeof getFunctionName>[0], args: unknown) => {
        if (getFunctionName(mutation) === "teams:confirmProfile") {
          setConfirmations(value => value + 1);
          if (scenario !== "delete-developer" || JSON.stringify(args) !== JSON.stringify({ teamId, membershipId: members[0]._id })) throw failure;
          members = members.map(member => ({ ...member, profileConfirmed: true }));
          notify();
          return null;
        }
        count++; setWrites(count); setLast(JSON.stringify({ function: getFunctionName(mutation), args }));
        try {
          if (getFunctionName(mutation) !== "teams:deleteEmpty") throw new Error("Unexpected synthetic write");
          if (scenario === "delete-pending") await new Promise<void>(resolve => { release = resolve; });
          if (scenario === "delete-uncertain" || scenario === "delete-missing") throw failure;
          if (scenario === "delete-denied") throw new ConvexError("FORBIDDEN");
          if (scenario === "delete-stale") throw new ConvexError("TEAM_NOT_EMPTY");
          if (scenario === "delete-already") throw new ConvexError("TEAM_DELETED");
          if (scenario !== "delete-delayed") remove();
          return null;
        } finally { setSettled(value => value + 1); }
      },
    } as unknown as ConvexReactClient;
    return {
      client, remove, resolve: () => release?.(),
      guestOpened: () => { members = members.map(row => row.subject === "user_guest" ? { ...row, profileConfirmed: true } : row); notify(); },
      rename: () => { memberships = memberships.map(item => item.team._id === teamId ? { ...item, team: { ...item.team, name: "Renamed empty team" } } : item); context = makeContext("Renamed empty team"); notify(); },
      block: () => { context = makeContext(teamName, ["runs"]); notify(); },
      demote: () => { memberships = memberships.map(item => item.team._id === teamId ? { ...item, role: "viewer" } : item); members = members.map(item => ({ ...item, role: "viewer" })); notify(); },
      query: (state: "error" | "loading") => { context = state === "error" ? failure : undefined; notify(); },
      denyRoster: () => { rosterError = true; notify(); },
    };
  });
  return <>
    <p className="supporting">Synthetic empty-team deletion fixture. No real accounts, content, backend changes or worker execution.</p>
    <ConvexProvider client={transport.client}><ConnectedWorkspace override={override} /></ConvexProvider>
    <aside aria-label="Synthetic deletion controls">
      <output aria-label="Profile confirmations">{confirmations}</output>
      {scenario === "delete-legacy" && <button onClick={transport.guestOpened}>Simulate guest opening workspace</button>}
      <output aria-label="Deletion requests">{writes}</output><output aria-label="Settled deletion requests">{settled}</output><output aria-label="Last deletion request" hidden>{last}</output>
      <button onClick={transport.resolve}>Resolve deletion</button><button onClick={transport.remove}>Remove deleted team reactively</button><button onClick={transport.rename}>Rename deletion team</button><button onClick={transport.block}>Add retained run</button><button onClick={transport.demote}>Demote deleting owner</button><button onClick={() => transport.query("loading")}>Load deletion context</button><button onClick={() => transport.query("error")}>Fail deletion context</button><button onClick={transport.denyRoster}>Deny deletion roster</button><button onClick={() => setOverride({ kind: "signed_out" })}>Lose deletion session</button><button onClick={() => setOverride({ kind: "unavailable" })}>Lose deletion connection</button>
    </aside>
  </>;
}
