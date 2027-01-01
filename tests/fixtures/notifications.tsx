// Synthetic in-memory transport, with no live identity, backend, storage or run writes.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import type { Id } from "../../convex/_generated/dataModel";
import { ConnectedNotifications } from "../../src/components/workspace/notifications";
import { ConnectedRuns } from "../../src/components/workspace/connected-runs";
import { ConnectedSearchResults } from "../../src/components/workspace/workspace-search";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { useRecordNavigation } from "../../src/components/workspace/record-navigation";
import type { NotificationData, RunHistoryData, TeamReports, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";
import { record } from "./runs";

const teamId = "synthetic_notification_team" as Id<"teams">;
const otherTeamId = "synthetic_notification_other" as Id<"teams">;
const membership: VisibleMembership = { team: { _id: teamId, _creationTime: 1, name: "Synthetic panel team", createdBy: "user_synthetic" }, role: "developer" };

function RunDestination() {
  const navigation = useRecordNavigation();
  return <><p role="status">Exact synthetic run: {navigation?.runId ?? "none"}</p><p role="status">Exact synthetic report: {navigation?.reportId ?? "none"}</p></>;
}

export function NotificationsFixture({ scenario }: { scenario: string }) {
  const [access, setAccess] = useState("ready");
  const [subject, setSubject] = useState("user_synthetic");
  const [role, setRole] = useState<VisibleMembership["role"]>(scenario.includes("viewer") ? "viewer" : "developer");
  const [transport] = useState(() => {
    let mode = scenario.includes("loading") ? "loading" : scenario === "notifications-error" ? "error" : scenario === "notifications-missing" ? "missing" : scenario === "notifications-read-denied" ? "denied" : scenario === "notifications-read-unauthenticated" ? "unauthenticated" : "ready";
    let writes = 0;
    let searchMode = scenario.includes("search-loading") ? "loading" : scenario.includes("search-error") ? "error" : "ready";
    const searchQueries = new Set<string>();
    let lastFunction = "";
    let release: (() => void) | undefined;
    const listeners = new Set<() => void>();
    const cache = new Map<string, unknown>();
    const entries: NotificationData["entries"] = scenario.includes("empty") ? [] : ["assertion_mismatch", "execution_failed", "cleanup_failed", "lease_expired"].map((kind, index) => ({
      id: `synthetic_notification_${index}` as Id<"notifications">, runId: `synthetic_issue_run_${index}` as Id<"runs">, kind: kind as NotificationData["entries"][number]["kind"],
      reportTitle: index === 0 && scenario.includes("long") ? "Synthetic navigation panel <script>literal text</script> with an extremely long report title and Unbroken".concat("Panel".repeat(60)) : `Synthetic panel issue ${index + 1}`,
      targetName: "Synthetic navigation app", recordedAt: Date.UTC(2027, 0, 1, 10, index), read: index === 3,
    }));
    const details = entries.map(item => {
      const detail = record(item.runId, item.kind === "assertion_mismatch" ? "completed" : "failed", { failureCode: item.kind });
      return { ...detail, run: { ...detail.run, teamId, report: { title: item.reportTitle, description: "Synthetic stored-run navigation fixture, not a live execution." }, target: { ...detail.run.target!, name: item.targetName } } };
    });
    const publish = () => { cache.clear(); for (const listener of listeners) listener(); };
    const client = {
      watchQuery: (reference: Parameters<typeof getFunctionName>[0], args: { teamId: Id<"teams">; status?: RunHistoryData["status"]; runId?: Id<"runs"> }) => ({
        localQueryResult: () => {
          const name = getFunctionName(reference);
          if (scenario.startsWith("notifications-details") && ["runs:inspect", "runs:get", "evidence:list"].includes(name)) {
            if (mode === "error" || scenario === "notifications-details-denied") throw new ConvexError("FORBIDDEN");
            const key = name + JSON.stringify(args);
            if (!cache.has(key)) {
              const detail = details.find(item => item.run.runId === args.runId);
              if (!detail || name !== "runs:get" && args.teamId !== teamId) throw new ConvexError("NOT_FOUND");
              const run = detail.run;
              cache.set(key, name === "runs:inspect" ? { ...detail, run: { ...run, teamId: scenario === "notifications-details-foreign" ? otherTeamId : teamId } } : name === "runs:get" ? { _id: run.runId, _creationTime: run.requestedAt, teamId, reportId: "synthetic_notification_report", targetId: "synthetic_notification_target", plan: run.plan, status: run.status, requestedBy: run.requestedBy } : { teamId, runId: run.runId, canUpload: false, entries: [], hasMore: false });
            }
            return cache.get(key);
          }
          if (name === "reports:list" || name === "runs:history") {
            const key = `${name}:${args.teamId}:${args.status ?? ""}`;
            searchQueries.add(key);
            if (searchMode === "error") throw new Error("Synthetic secret search provider payload");
            if (searchMode === "loading") return undefined;
            if (!cache.has(key)) {
              const reports: TeamReports = args.teamId !== teamId || scenario.includes("search-empty") ? [] : Array.from({ length: 8 }, (_, index) => ({ _id: `synthetic_search_report_${index}` as Id<"reports">, _creationTime: index + 1, teamId: scenario.includes("search-foreign-report") ? otherTeamId : teamId, targetId: "synthetic_search_target" as Id<"targets">, title: index === 0 && scenario.includes("long") ? "Synthetic panel <script>literal search</script> ".concat("Unbroken".repeat(45)) : `Synthetic panel report ${index + 1}`, description: "Synthetic report", createdBy: "user_synthetic" }));
              const history: RunHistoryData = { teamId: scenario.includes("search-foreign-run") ? otherTeamId : args.teamId, status: args.status!, hasMore: true, entries: args.teamId !== teamId || scenario.includes("search-empty") ? [] : [{ runId: `synthetic_search_run_${args.status}` as Id<"runs">, teamId: args.teamId, status: args.status as RunHistoryData["entries"][number]["status"], reportTitle: `Synthetic panel run ${args.status}`, targetName: "Synthetic navigation app", targetOrigin: "https://example.test", requestedAt: Date.UTC(2027, 0, 1) + (args.status === "running" ? 100 : 0), completedAt: null, observationKind: "not_recorded" }] };
              if (scenario.includes("search-wrong-status")) { history.status = "completed"; history.entries = history.entries.map(entry => ({ ...entry, status: "completed" })); }
              cache.set(key, name === "reports:list" ? reports : history);
            }
            return cache.get(key);
          }
          if (name !== "notifications:list") throw new Error("Unexpected synthetic notification query");
          if (mode === "missing") throw new Error("Could not find public function for 'notifications:list'. Synthetic private notification diagnostic.");
          if (mode === "denied" || mode === "unauthenticated") throw new ConvexError(mode === "denied" ? "FORBIDDEN" : "UNAUTHENTICATED");
          if (mode === "error") throw new Error("Synthetic raw provider details must remain private");
          if (mode === "loading") return undefined;
          if (!cache.has(args.teamId)) cache.set(args.teamId, { teamId: scenario === "notifications-foreign" ? otherTeamId : args.teamId, entries: args.teamId === teamId ? entries.map(item => ({ ...item })) : [], hasMore: scenario.includes("partial"), omitted: scenario.includes("omitted") });
          return cache.get(args.teamId);
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, journal: () => undefined,
      }),
      mutation: async (reference: Parameters<typeof getFunctionName>[0], args: { notificationId: Id<"notifications">; read: boolean }) => {
        lastFunction = getFunctionName(reference); writes++; publish();
        if (lastFunction !== "notifications:setRead") throw new Error("No synthetic run writes permitted");
        if (scenario.includes("pending")) await new Promise<void>(resolve => { release = resolve; });
        if (scenario.includes("denied")) throw new ConvexError("FORBIDDEN");
        if (scenario.includes("uncertain")) throw new Error("Synthetic secret provider details");
        const item = entries.find(entry => entry.id === args.notificationId);
        if (!item) throw new ConvexError("NOT_FOUND");
        item.read = args.read; publish(); return null;
      },
    } as unknown as ConvexReactClient;
    return { client, count: () => writes, searches: () => searchQueries.size, last: () => lastFunction, release: () => release?.(), change: (value: string) => { mode = value; publish(); }, failSearch: () => { searchMode = "error"; publish(); } };
  });
  const [, refresh] = useState(0);
  const state: WorkspaceState = access === "removed" ? { kind: "ready", memberships: [] } : access === "offline" ? { kind: "unavailable" } : access === "signed_out" ? { kind: "signed_out" } : { kind: "ready", memberships: [{ ...membership, role }, { team: { ...membership.team, _id: otherTeamId, name: "Synthetic other team" }, role: "viewer" }] };
  return <ConvexProvider client={transport.client}>
    <div className="fixture-controls" aria-label="Synthetic notification controls">
      <button onClick={() => transport.change("missing")}>Simulate missing notification function</button><button onClick={() => transport.change("ready")}>Restore notification reads</button>
      <button onClick={() => transport.failSearch()}>Fail search query</button><output aria-label="Search query count">{transport.searches()}</output>
      <button onClick={() => setAccess("removed")}>Remove membership</button><button onClick={() => setAccess("offline")}>Lose connection</button><button onClick={() => setAccess("signed_out")}>End session</button><button onClick={() => setRole("viewer")}>Become viewer</button><button onClick={() => setSubject("user_other")}>Change account</button><button onClick={() => transport.change("error")}>Fail notification query</button><button onClick={() => { transport.release(); refresh(value => value + 1); }}>Resolve notification save</button><button onClick={() => refresh(value => value + 1)}>Inspect write count</button><output aria-label="Notification writes">{transport.count()}</output><output aria-label="Last notification write">{transport.last()}</output>
    </div>
    <WorkspaceScreen currentSubject={subject} state={state} initialLocation={{ team: teamId, section: "overview" }} renderSearch={(member, query, onDone) => <ConnectedSearchResults membership={member} query={query} onDone={onDone} />} renderNotifications={(member, lock) => <ConnectedNotifications membership={member} onNavigationLockChange={lock} />} renderSettings={(member, _section, lock) => scenario.startsWith("notifications-details") ? <ConnectedRuns membership={member} onNavigationLockChange={lock} /> : <RunDestination />} />
  </ConvexProvider>;
}
