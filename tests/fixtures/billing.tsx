// Synthetic transport only. No real identities, backend records or billing writes.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { ConnectedTeamOverview } from "../../src/components/workspace/connected-overview";
import { ConnectedSettings } from "../../src/components/workspace/connected-settings";
import type { SpendingHistoryData, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";

const teamId = "synthetic_billing_team" as Id<"teams">;
const otherTeam = "synthetic_other_billing_team" as Id<"teams">;
const subject = "user_billingowner";
const membership = (id = teamId, role: VisibleMembership["role"] = "owner"): VisibleMembership => ({ role, team: { _id: id, _creationTime: 1, name: id === teamId ? "Synthetic billing team" : "Other synthetic team", createdBy: subject } });

export function BillingFixture({ scenario }: { scenario: string }) {
  const [memberships, setMemberships] = useState([membership(teamId, scenario.includes("viewer") ? "viewer" : scenario.includes("developer") ? "developer" : scenario.includes("admin") ? "admin" : "owner"), membership(otherTeam)]);
  const [override, setOverride] = useState<Exclude<WorkspaceState, { kind: "ready" }>>();
  const [locked, setLocked] = useState(false);
  const [queryList, setQueryList] = useState("");
  const [transport] = useState(() => {
    let mode = "ready";
    let writes = 0;
    const listeners = new Set<() => void>();
    const cache = new Map<string, unknown>();
    const queries = new Set<string>();
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: { teamId: Id<"teams">; cursor?: string | null }) => ({
        localQueryResult: () => {
          const name = getFunctionName(query);
          queries.add(name);
          if (mode === "error" || mode === "history-error" && name === "runs:spendingHistory") throw new Error("Synthetic raw billing transport payload must stay hidden");
          if (mode === "loading" || scenario === "billing-loading") return undefined;
          const key = `${name}:${JSON.stringify(args)}`;
          if (cache.has(key)) return cache.get(key);
          let data: unknown;
          const own = args.teamId === teamId;
          if (name === "runs:spending") {
            if (scenario === "billing-summary-error") throw new Error("Synthetic missing balance query");
            const reserved = scenario === "billing-unknown" ? null : scenario === "billing-zero" || !own ? 0 : scenario === "billing-exhausted" ? 5_000_000 : 2_500_000;
            data = { teamId: scenario === "billing-foreign-summary" ? otherTeam : args.teamId, currency: "USD", limitMicros: 5_000_000, reservedMicros: reserved, remainingMicros: reserved === null ? null : 5_000_000 - reserved };
          } else if (name === "runs:spendingHistory") {
            if (scenario === "billing-history-error") throw new Error("Synthetic missing history query");
            const older = args.cursor === "synthetic_older";
            const page: SpendingHistoryData["page"] = !own || scenario === "billing-zero" || scenario === "billing-empty" || scenario === "billing-empty-page" && !older ? [] : (older ? [3] : [1, 2]).map(index => ({
              teamId: scenario === "billing-foreign-row" ? otherTeam : args.teamId,
              runId: `synthetic_billing_run_${index}` as Id<"runs">,
              status: index === 2 ? "failed" : "completed",
              reportTitle: `Synthetic panel report ${index}${scenario.includes("long") ? " with a very long unbroken reference abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz" : ""}`,
              targetName: "Synthetic navigation app", amountMicros: scenario === "billing-invalid-reservation" ? null : older ? 1 : index === 1 ? 1_250_000 : 1_249_999,
              reservedAt: scenario === "billing-invalid-reservation" ? null : Date.UTC(2027, 0, 1, 12 - index),
            }));
            data = { teamId: scenario === "billing-foreign-history" ? otherTeam : args.teamId, page, isDone: older || !own || scenario === "billing-empty" || scenario === "billing-zero", continueCursor: older ? "synthetic_end" : "synthetic_older" };
          } else if (name === "teams:members") data = [];
          else if (name === "teams:deletionContext") data = { teamId: args.teamId, blockers: ["runs"], canDelete: false };
          else if (name === "runs:history") data = { teamId: args.teamId, status: "needs_attention", entries: [], hasMore: false };
          else if (name === "reports:list" || name === "targets:list") data = [];
          else throw new Error("Unexpected synthetic billing query");
          cache.set(key, data);
          return data;
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        journal: () => undefined,
      }),
      mutation: async () => { writes++; throw new Error("Billing must stay read-only"); },
    } as unknown as ConvexReactClient;
    return { client, queries, writes: () => writes, change: (next: string) => { mode = next; cache.clear(); for (const listener of listeners) listener(); } };
  });
  return <>
    <p>Synthetic billing fixture. All amounts and records are supplied test data.</p>
    <ConvexProvider client={transport.client}><WorkspaceScreen currentSubject={subject} accountName="Synthetic operator"
      state={override ?? { kind: "ready", memberships }} initialLocation={new URLSearchParams(location.search).has("team") ? undefined : { team: teamId, section: scenario.includes("overview") ? "overview" : "billing" }}
      renderOverview={(selected, navigation, openTargets, openBilling) => <ConnectedTeamOverview membership={selected} locked={locked || navigation.locked} onOpenBilling={openBilling} onOpenReports={navigation.openReport} onOpenTargets={openTargets} onOpenRuns={navigation.openRun} />}
      renderSettings={(selected, section, onNavigationLockChange) => section === "billing" ? <><ConnectedSettings membership={selected} section="billing" currentSubject={subject} onNavigationLockChange={onNavigationLockChange} /><button type="button" onClick={() => { setLocked(true); onNavigationLockChange(true); }}>Lock billing navigation</button></> : <p>Synthetic {section} destination</p>}
    /></ConvexProvider>
    <aside aria-label="Synthetic billing controls">
      <output aria-label="Billing writes">{transport.writes()}</output>
      <output aria-label="Billing queries">{queryList}</output>
      <button type="button" onClick={() => setQueryList([...transport.queries].sort().join(","))}>Inspect billing queries</button>
      <button type="button" onClick={() => transport.change("error")}>Deny billing reads</button>
      <button type="button" onClick={() => transport.change("history-error")}>Deny billing history</button>
      <button type="button" onClick={() => transport.change("loading")}>Load billing reads</button>
      <button type="button" onClick={() => transport.change("ready")}>Restore billing reads</button>
      <button type="button" onClick={() => setMemberships(current => current.map(item => ({ ...item, role: "viewer" })))}>Change billing role</button>
      <button type="button" onClick={() => setMemberships(current => current.filter(item => item.team._id !== teamId))}>Remove billing membership</button>
      <button type="button" onClick={() => setOverride({ kind: "signed_out" })}>Lose billing session</button>
      <button type="button" onClick={() => setOverride({ kind: "unavailable" })}>Lose billing connection</button>
    </aside>
  </>;
}
