// Synthetic connected factory adapter. No live records, authentication or vendor execution.
import { useEffect, useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { ConnectedFactory } from "../../src/components/workspace/connected-factory";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { useRecordNavigation } from "../../src/components/workspace/record-navigation";
import type { FactoryData } from "../../src/components/workspace/factory-section";
import type { FactoryDestination, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";

const teamId = "synthetic_factory_team" as Id<"teams">;
const otherId = "synthetic_factory_other" as Id<"teams">;

function Destination({ section, onLock }: { section: FactoryDestination | "access" | "billing"; onLock: (locked: boolean) => void }) {
  const navigation = useRecordNavigation();
  useEffect(() => () => onLock(false), [onLock]);
  return <section><h2>Synthetic {section} destination</h2><p>Exact record: {navigation?.runId ?? navigation?.reportId ?? "none"}</p><p>{navigation?.newReport ? "New report form selected" : "Existing records selected"}</p><button type="button" onClick={() => onLock(true)}>Hold pending change</button></section>;
}

export function FactoryFixture({ scenario }: { scenario: string }) {
  const role: VisibleMembership["role"] = scenario.includes("viewer") ? "viewer" : scenario.includes("owner") ? "owner" : scenario.includes("admin") ? "admin" : "developer";
  const [memberships, setMemberships] = useState<VisibleMembership[]>([
    { team: { _id: teamId, _creationTime: 1, name: "Synthetic navigation team", createdBy: "user_synthetic" }, role },
    { team: { _id: otherId, _creationTime: 1, name: "Synthetic other team", createdBy: "user_synthetic" }, role },
  ]);
  const [access, setAccess] = useState<WorkspaceState["kind"]>("ready");
  const [subject, setSubject] = useState("user_synthetic");
  const [inspection, setInspection] = useState("");
  const [transport] = useState(() => {
    let mode = scenario === "factory-loading" ? "loading" : scenario === "factory-error" ? "error" : "ready";
    let writes = 0;
    const queries = new Set<string>();
    const cache = new Map<string, unknown>();
    const listeners = new Set<() => void>();
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: { teamId: Id<"teams"> }) => ({
        localQueryResult: () => {
          const name = getFunctionName(query);
          queries.add(`${name}:${args.teamId}`);
          if (mode === "error" || scenario === `factory-error-${name.split(":")[0]}`) throw new Error("Synthetic raw provider error must stay hidden");
          if (mode === "loading") return undefined;
          const key = `${name}:${args.teamId}`;
          if (cache.has(key)) return cache.get(key);
          const current = args.teamId;
          const foreign = "synthetic_foreign_team" as Id<"teams">;
          const targetId = `synthetic_target_${current}` as Id<"targets">;
          const title = current === teamId ? "Synthetic navigation report" : "Synthetic other report";
          const empty = scenario.includes("empty") || current === otherId;
          const targets: FactoryData["targets"] = [{ _id: targetId, _creationTime: 1, teamId: scenario === "factory-foreign-target" ? foreign : current, name: "Synthetic navigation app", origin: "https://fixture.reprorelay.dev", enabled: !scenario.includes("no-target"), createdBy: "user_synthetic" }];
          const reports: FactoryData["reports"] = empty ? [] : [{ _id: `synthetic_report_${current}` as Id<"reports">, _creationTime: 1, teamId: scenario === "factory-foreign-report" ? foreign : current, targetId, title, description: "Synthetic report" , createdBy: "user_synthetic" }];
          const entry = (status: "awaiting_approval" | "queued", index: number): FactoryData["queue"]["awaiting"][number] => ({
            runId: `synthetic_factory_${status}_${index}` as Id<"runs">, teamId: scenario === "factory-foreign-run" ? foreign : current, status, requestedAt: 1, requestedBy: "user_synthetic_requester", requestedByCurrentUser: scenario === "factory-self", approvedBy: status === "queued" ? "user_independent" : null, approvedAt: status === "queued" ? 2 : null,
            report: scenario === "factory-invalid-context" ? null : { title: `${title} ${status} ${index}${scenario === "factory-long" ? " with a very long international navigation report <img src=x onerror=alert(1)> " + "x".repeat(150) : ""}`, description: "Synthetic" },
            target: { name: "Synthetic navigation app", origin: "https://fixture.reprorelay.dev", enabled: !scenario.includes("no-target") },
            plan: scenario === "factory-invalid-context" ? null : { version: 1, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="heading"]', expected: "Welcome" }] },
            canApprove: false, canCancel: false, approvalBlock: scenario === "factory-self" ? "self" : status === "queued" ? "already_approved" : "role",
          });
          const count = scenario === "factory-many" ? 50 : 1;
          const queue: FactoryData["queue"] = { canManage: role === "owner" || role === "admin", awaiting: empty || scenario.includes("no-target") ? [] : Array.from({ length: count }, (_, i) => entry("awaiting_approval", i)), queued: empty || scenario.includes("no-target") || scenario === "factory-awaiting" ? [] : Array.from({ length: count }, (_, i) => entry("queued", i)), hasMoreAwaiting: count === 50, hasMoreQueued: count === 50 };
          const dispatch: NonNullable<FactoryData["dispatch"]> = {
            teamId: scenario === "factory-foreign-dispatch" ? foreign : current, hasMoreWorkers: false, hasMoreOutcomes: false,
            workers: scenario.includes("dispatch") ? [{ workerId: "synthetic_worker" as Id<"workers">, teamId: current, state: scenario.includes("stopped") ? "stopped" : scenario.includes("busy") ? "busy" : "waiting", claims: 1, maxRuns: 2, lastSeenAt: Date.now() - (scenario.includes("stale") ? 60_000 : 0), expiresAt: Date.now() + (scenario.includes("expired") ? -1 : 500_000), activeRunId: scenario.includes("busy") ? "synthetic_active_run" as Id<"runs"> : null, progress: scenario.includes("busy") ? { stage: "cleanup", at: Date.now() } : null }] : [],
            outcomes: scenario.includes("dispatch") ? [{ runId: "synthetic_completed_run" as Id<"runs">, status: "completed", completedAt: Date.now(), failureCode: null }] : [],
          };
          if (!["targets:list", "reports:list", "runs:queue", "dispatch:overview"].includes(name)) throw new Error("Unexpected factory query");
          const value = name === "targets:list" ? targets : name === "reports:list" ? reports : name === "dispatch:overview" ? dispatch : queue;
          cache.set(key, value);
          return value;
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        journal: () => undefined,
      }),
      mutation: async () => { writes++; throw new Error("Factory must remain read-only"); },
      action: async () => { writes++; throw new Error("Factory must remain read-only"); },
    } as unknown as ConvexReactClient;
    return { client, inspect: () => JSON.stringify({ writes, queries: [...queries].sort() }), change: (next: string) => { mode = next; cache.clear(); for (const listener of listeners) listener(); } };
  });
  return <>
    <p>Synthetic Factory fixture. No live accounts, paid browsers or application writes.</p>
    <ConvexProvider client={transport.client}><WorkspaceScreen
      currentSubject={subject}
      initialLocation={new URLSearchParams(location.search).has("team") ? undefined : { team: teamId, section: "factory" }}
      state={access === "ready" ? { kind: "ready", memberships } : { kind: access as "signed_out" | "unavailable" | "loading" | "error" }}
      renderFactory={(membership, navigation, openSection) => <ConnectedFactory membership={membership} navigation={navigation} openSection={openSection} workerAvailable={scenario !== "factory-no-worker"} />}
      renderSettings={(membership, section, onLock) => <Destination section={section} onLock={onLock} />}
      renderWorker={scenario === "factory-no-worker" ? undefined : () => <h2>Synthetic worker destination</h2>}
    /></ConvexProvider>
    <aside aria-label="Synthetic factory controls">
      <button type="button" onClick={() => setMemberships(current => current.map(m => ({ ...m, role: "viewer" })))}>Demote factory role</button>
      <button type="button" onClick={() => setMemberships(current => current.filter(m => m.team._id !== teamId))}>Remove factory membership</button>
      <button type="button" onClick={() => setAccess("signed_out")}>Lose factory session</button>
      <button type="button" onClick={() => setAccess("unavailable")}>Lose factory connection</button>
      <button type="button" onClick={() => setSubject("user_synthetic_changed")}>Change factory account</button>
      <button type="button" onClick={() => transport.change("error")}>Fail factory queries</button>
      <button type="button" onClick={() => transport.change("loading")}>Reload factory queries</button>
      <button type="button" onClick={() => setInspection(transport.inspect())}>Inspect factory transport</button>
      <output aria-label="Factory transport">{inspection}</output>
    </aside>
  </>;
}
