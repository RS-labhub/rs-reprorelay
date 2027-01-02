// Synthetic connected overview fixture. No real authentication, backend, mutations or browser execution.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import type { Id } from "../../convex/_generated/dataModel";
import { ConnectedTeamOverview } from "../../src/components/workspace/connected-overview";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import type { RunHistoryData, TeamReports, TeamTargets, VisibleMembership } from "../../src/components/workspace/types";

const teamId = "synthetic_overview_team" as Id<"teams">;
const targetId = "synthetic_overview_target" as Id<"targets">;
const baseTime = Date.UTC(2026, 11, 31, 9);

export function OverviewFixture({ scenario }: { scenario: string }) {
  const initialRole: VisibleMembership["role"] = scenario.includes("viewer") ? "viewer" : scenario.includes("admin") ? "admin" : scenario.includes("owner") ? "owner" : "developer";
  const [membership, setMembership] = useState<VisibleMembership>({ team: { _id: teamId, _creationTime: 1, name: "Synthetic checkout team", createdBy: "user_synthetic_owner" }, role: initialRole });
  const [locked, setLocked] = useState(false);
  const [access, setAccess] = useState("ready");
  const [destination, setDestination] = useState("");
  const [renameWrites, setRenameWrites] = useState(0);
  const [renameInput, setRenameInput] = useState("");
  const [releaseRename, setReleaseRename] = useState<() => void>();
  const [transport] = useState(() => {
    let mode = scenario === "overview-loading" ? "loading" : scenario === "overview-error" ? "error" : "ready";
    let mutations = 0;
    const queries = new Set<string>();
    const cache = new Map<string, unknown>();
    const listeners = new Set<() => void>();
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: { teamId: Id<"teams"> }) => ({
        localQueryResult: () => {
          const name = getFunctionName(query);
          queries.add(name);
          if (mode === "error") throw new Error("Synthetic raw provider payload must remain hidden");
          if (mode === "loading") return undefined;
          const key = `${name}:${args.teamId}`;
          if (cache.has(key)) return cache.get(key);
          const foreignTeam = "synthetic_foreign_team" as Id<"teams">;
          if (name === "runs:spending") {
            const spending = { teamId: args.teamId, currency: "USD", limitMicros: 5_000_000, reservedMicros: 0, remainingMicros: 5_000_000 };
            cache.set(key, spending); return spending;
          }
          const targets: TeamTargets = args.teamId === teamId ? [{ _id: targetId, _creationTime: 1, teamId: scenario === "overview-foreign-target" ? foreignTeam : teamId, name: "Synthetic checkout", origin: "https://fixture.reprorelay.dev", enabled: !scenario.includes("no-target"), createdBy: "user_synthetic_owner" }] : [];
          const reports: TeamReports = args.teamId !== teamId || scenario === "overview-empty" ? [] : Array.from({ length: 7 }, (_, index) => ({ _id: `synthetic_overview_report_${index + 1}` as Id<"reports">, _creationTime: baseTime + index * 60_000, teamId: scenario === "overview-foreign-report" ? foreignTeam : teamId, targetId, createdBy: "user_synthetic_developer", title: `Synthetic report ${index + 1}${scenario.includes("long") ? " with a very long description of an international checkout assertion that needs careful review" : ""}`, description: "Synthetic supplied report, not a live record." }));
          if (name === "runs:history") {
            if (scenario === "overview-attention-error") throw new Error("Synthetic raw provider payload must remain hidden");
            if (scenario === "overview-attention-loading") return undefined;
            const issueKinds = ["assertion_mismatch", "execution_failed", "cleanup_failed", "lease_expired", "assertion_mismatch", "execution_failed"] as const;
            const kinds = scenario.includes("many") ? Array.from({ length: 50 }, (_, index) => issueKinds[index % issueKinds.length]) : issueKinds;
            const history: RunHistoryData = { teamId: scenario === "overview-foreign-issue" ? foreignTeam : args.teamId, status: "needs_attention", hasMore: scenario === "overview-attention-partial", entries: args.teamId !== teamId || scenario === "overview-empty" || scenario === "overview-attention-partial" ? [] : kinds.map((kind, index) => ({ runId: `synthetic_overview_run_${index + 1}` as Id<"runs">, teamId, status: kind === "assertion_mismatch" ? "completed" : "failed", reportTitle: `Synthetic issue ${index + 1}${scenario.includes("long") ? " with a very long international navigation panel expectation requiring review" : ""}`, targetName: "Synthetic navigation app", targetOrigin: "https://fixture.reprorelay.dev", observationKind: kind, requestedAt: baseTime - index * 60_000, completedAt: baseTime + 1000 - index * 60_000 })) };
            cache.set(key, history); return history;
          }
          if (name !== "reports:list" && name !== "targets:list") throw new Error("Unexpected overview query");
          const value = name === "reports:list" ? reports : targets;
          cache.set(key, value);
          return value;
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        journal: () => undefined,
      }),
      mutation: async () => { mutations++; throw new Error("No writes permitted in the overview fixture"); },
    } as unknown as ConvexReactClient;
    return { client, queries, mutationCount: () => mutations, change: (next: string) => { mode = next; cache.clear(); for (const listener of listeners) listener(); } };
  });
  return <>
    <p className="supporting">Synthetic connected overview fixture. All memberships and activity are supplied test data.</p>
    <ConvexProvider client={transport.client}>{scenario.includes("shell") ? <WorkspaceScreen
      state={access === "ready" ? { kind: "ready", memberships: [membership] } : { kind: access === "signed_out" ? "signed_out" : "unavailable" }}
      initialLocation={{ team: teamId, section: "overview" }}
      renameTeam={async args => {
        setRenameWrites(count => count + 1);
        setRenameInput(JSON.stringify(args));
        if (scenario.includes("rename-pending")) await new Promise<void>(resolve => setReleaseRename(() => resolve));
        if (scenario.includes("rename-uncertain")) throw new Error("Synthetic raw provider payload must remain hidden");
        if (scenario.includes("rename-denied")) throw new ConvexError("FORBIDDEN");
        if (scenario.includes("rename-stale")) throw new ConvexError("TEAM_CHANGED");
        setMembership(current => ({ ...current, team: { ...current.team, name: args.name } }));
      }}
      renderOverview={(selected, navigation, openTargets, openBilling) => <ConnectedTeamOverview membership={selected} locked={locked || navigation.locked} onOpenReports={(id, create) => create ? navigation.openNewReport() : navigation.openReport(id)} onOpenTargets={openTargets} onOpenRuns={navigation.openRun} onOpenBilling={openBilling} />}
      renderSettings={(_selected, section) => <p>Synthetic {section} destination</p>}
    /> : <main className="workspace-main"><h1>Team overview</h1>{access !== "ready" ? <p role="alert">{access === "signed_out" ? "Sign in again to confirm your access." : "Team data is hidden while the connection is unavailable."}</p> : <ConnectedTeamOverview key={`${membership.team._id}:${membership.role}`} membership={membership} locked={locked} onOpenReports={(id, create) => setDestination(create ? "new-report" : id ?? "reports")} onOpenTargets={() => setDestination("targets")} onOpenRuns={id => setDestination(id ?? "runs")} />}</main>}</ConvexProvider>
    <aside aria-label="Synthetic overview controls">
      <output aria-label="Overview destination">{destination}</output>
      <output aria-label="Overview mutations">{transport.mutationCount()}</output>
      <output aria-label="Rename mutations">{renameWrites}</output>
      <output aria-label="Rename input">{renameInput}</output>
      <button type="button" onClick={() => releaseRename?.()}>Resolve team rename</button>
      <button type="button" onClick={() => setMembership(current => ({ ...current, team: { ...current.team, name: "Team renamed elsewhere" } }))}>Rename team elsewhere</button>
      <button type="button" onClick={() => transport.change("error")}>Simulate activity error</button>
      <button type="button" onClick={() => transport.change("loading")}>Simulate activity loading</button>
      <button type="button" onClick={() => transport.change("ready")}>Restore activity</button>
      <button type="button" onClick={() => setMembership(current => ({ ...current, role: "viewer" }))}>Simulate viewer role</button>
      <button type="button" onClick={() => setMembership(current => ({ ...current, team: { ...current.team, _id: "synthetic_other_overview_team" as Id<"teams"> } }))}>Switch overview team</button>
      <button type="button" onClick={() => setLocked(true)}>Lock workspace navigation</button>
      <button type="button" onClick={() => setAccess("signed_out")}>Simulate overview session loss</button>
      <button type="button" onClick={() => setAccess("unavailable")}>Simulate overview connection loss</button>
      <button type="button" onClick={() => setDestination([...transport.queries].sort().join(","))}>Inspect overview queries</button>
    </aside>
  </>;
}
