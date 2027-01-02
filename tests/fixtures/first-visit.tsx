// Synthetic transport for the shipped workspace and connected sections.
// All records are in memory; no authentication, remote service or worker is used.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { ConnectedTeamOverview } from "../../src/components/workspace/connected-overview";
import { ConnectedReports } from "../../src/components/workspace/connected-reports";
import { ConnectedQueue } from "../../src/components/workspace/connected-queue";
import { ConnectedRuns } from "../../src/components/workspace/connected-runs";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { inspectObservation, needsAttention } from "../../src/lib/domain/run-inspection";
import { planSchema } from "../../src/lib/domain/plan";
import type { ApprovalQueueData, RunInspectionData, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";

const teamId = "synthetic_first_team" as Id<"teams">;
const targetId = "synthetic_first_target" as Id<"targets">;
const reportId = "synthetic_first_report" as Id<"reports">;
const runId = "synthetic_first_run" as Id<"runs">;
const olderReportId = "synthetic_first_older_report" as Id<"reports">;
const olderRunId = "synthetic_first_older_run" as Id<"runs">;
const now = Date.UTC(2026, 11, 31, 12);
const target: Doc<"targets"> = { _id: targetId, _creationTime: 1, teamId, name: "Synthetic issue tracker", origin: "https://fixture.reprorelay.dev", enabled: true, createdBy: "user_synthetic" };
const plan = { version: 1 as const, origin: target.origin, path: "/issues", actions: [{ kind: "click" as const, selector: '[data-testid="menu"]' }, { kind: "assert_text" as const, selector: '[data-testid="navigation"]', expected: "Projects" }] };
const report: Doc<"reports"> = { _id: reportId, _creationTime: now, teamId, targetId, createdBy: "user_other", title: "Navigation panel does not open", description: "Open the app and click Menu. Expected the navigation panel to show Projects." };
const seedRun: Doc<"runs"> = { _id: runId, _creationTime: now, teamId, targetId, reportId, requestedBy: "user_other", plan, status: "awaiting_approval" };

export function FirstVisitFixture({ scenario }: { scenario: string }) {
  const [role, setRole] = useState<VisibleMembership["role"]>(scenario.includes("viewer") ? "viewer" : "owner");
  const [subject, setSubject] = useState("user_synthetic");
  const [removed, setRemoved] = useState(false);
  const [override, setOverride] = useState<Exclude<WorkspaceState, { kind: "ready" }>>();
  const [writes, setWrites] = useState(0);
  const [transport] = useState(() => {
    let reports: Doc<"reports">[] = scenario.includes("empty") ? [] : [report, { ...report, _id: olderReportId, title: "Older navigation report", _creationTime: 1 }];
    let runs: Doc<"runs">[] = [seedRun, { ...seedRun, _id: olderRunId, reportId: olderReportId, status: "completed", approvedBy: "user_reviewer", approvedAt: 2, result: { assertions: [{ step: 1, passed: false }] }, completedAt: 3, _creationTime: 1 }];
    let mode = "ready";
    let writeCount = 0;
    let release: (() => void) | undefined;
    const listeners = new Set<() => void>();
    const cache = new Map<string, unknown>();
    const notify = () => { cache.clear(); for (const listener of listeners) listener(); };
    function findRun(id: unknown) {
      const value = runs.find(entry => entry._id === id);
      if (!value) throw new Error("Synthetic unavailable run, raw details must stay hidden.");
      return value;
    }
    function inspection(value: Doc<"runs">): RunInspectionData {
      const source = reports.find(entry => entry._id === value.reportId);
      return {
        run: {
          runId: value._id, teamId: value.teamId, status: value.status, requestedAt: value._creationTime, requestedBy: value.requestedBy,
          approvedBy: value.approvedBy ?? null, approvedAt: value.approvedAt ?? null, claimedBy: value.claimedBy ?? null,
          leaseUntil: value.leaseUntil ?? null, completedAt: value.completedAt ?? null,
          report: source ? { title: source.title, description: source.description } : null,
          target: { name: target.name, origin: target.origin, enabled: true }, plan: value.plan,
          observation: inspectObservation({ status: value.status, plan: value.plan, result: value.result, failureCode: value.failureCode }),
        },
        events: [], hasMoreEvents: false, omittedEvents: false,
      };
    }
    function read(name: string, args: Record<string, unknown>): unknown {
      if (mode === "error") throw new Error("Synthetic query denied. Raw transport payload.");
      if (mode === "loading") return undefined;
      const ownTeam = args.teamId === teamId;
      if (name === "teams:members") return [];
      if (name === "runs:spending") return { teamId: args.teamId, currency: "USD", limitMicros: 5_000_000, reservedMicros: 0, remainingMicros: 5_000_000 };
      if (name === "teams:deletionContext") return { teamId: args.teamId, blockers: ["reports"], canDelete: false };
      if (name === "reports:list") return ownTeam ? reports.filter(entry => entry._id !== olderReportId) : [];
      if (name === "targets:list") return ownTeam ? [target] : [];
      if (name === "reports:get") {
        const source = reports.find(entry => entry._id === args.reportId);
        if (!source) throw new Error("Synthetic unavailable report.");
        return { report: source, runs: runs.filter(entry => entry.reportId === source._id) };
      }
      if (name === "runs:get") return findRun(args.runId);
      if (name === "runs:inspect") return inspection(findRun(args.runId));
      if (name === "runs:history") return { teamId: args.teamId, status: args.status, entries: ownTeam ? runs.filter(entry => (args.status === "needs_attention" ? needsAttention(entry.status, inspection(entry).run.observation.kind) : entry.status === args.status) && (entry._id !== olderRunId || scenario === "first-visit-issues")).map(value => ({ runId: value._id, teamId: value.teamId, status: value.status, requestedAt: value._creationTime, completedAt: value.completedAt ?? null, reportTitle: reports.find(entry => entry._id === value.reportId)?.title ?? null, targetName: target.name, targetOrigin: target.origin, observationKind: inspection(value).run.observation.kind })) : [], hasMore: false };
      if (name === "runs:queue") {
        const entries: ApprovalQueueData["awaiting"] = ownTeam ? runs.filter(entry => ["awaiting_approval", "queued"].includes(entry.status) && entry._id !== olderRunId).map(value => ({
          runId: value._id, teamId, status: value.status as "awaiting_approval" | "queued", requestedAt: value._creationTime,
          requestedBy: value.requestedBy, requestedByCurrentUser: value.requestedBy === "user_synthetic", approvedBy: value.approvedBy ?? null, approvedAt: value.approvedAt ?? null,
          report: inspection(value).run.report, target: { name: target.name, origin: target.origin, enabled: true }, plan: value.plan,
          canApprove: value.status === "awaiting_approval" && value.requestedBy !== "user_synthetic", canCancel: true,
          approvalBlock: value.status === "queued" ? "already_approved" : value.requestedBy === "user_synthetic" ? "self" : null,
        })) : [];
        return { canManage: true, awaiting: entries.filter(entry => entry.status === "awaiting_approval"), queued: entries.filter(entry => entry.status === "queued"), hasMoreAwaiting: false, hasMoreQueued: false };
      }
      if (name === "evidence:list") return { teamId: args.teamId, runId: args.runId, canUpload: false, entries: [], hasMore: false };
      if (name === "proposals:forRun") return { teamId: args.teamId, runId: args.runId, entries: [], hasMore: false };
      if (name === "verification:context") return { teamId: args.teamId, runId: args.runId, sourceRunId: args.runId, source: null, canRequest: false, requestBlock: "invalid_source", entries: [], hasMore: false, comparison: null };
      throw new Error("Unexpected synthetic query: " + name);
    }
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: Record<string, unknown>) => ({
        localQueryResult: () => {
          const name = getFunctionName(query);
          const key = name + JSON.stringify(args);
          if (!cache.has(key)) cache.set(key, read(name, args));
          return cache.get(key);
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        journal: () => undefined,
      }),
      mutation: async (query: Parameters<typeof getFunctionName>[0], args: Record<string, unknown>) => {
        setWrites(++writeCount);
        if (scenario.includes("pending")) await new Promise<void>(resolve => { release = resolve; });
        if (scenario.includes("uncertain")) throw new Error("Synthetic ambiguous write.");
        const name = getFunctionName(query);
        if (name === "reports:create") {
          const value: Doc<"reports"> = { ...report, _id: "synthetic_first_created_report" as Id<"reports">, createdBy: "user_synthetic", title: String(args.title), description: String(args.description), _creationTime: now + 1000 };
          reports = [value, ...reports];
          notify();
          return value._id;
        }
        if (name === "runs:request") {
          const value: Doc<"runs"> = { ...seedRun, _id: "synthetic_first_requested_run" as Id<"runs">, reportId: args.reportId as Id<"reports">, requestedBy: "user_synthetic", _creationTime: now + 2000, plan: planSchema.parse({ ...plan, path: args.path, actions: args.actions }) };
          runs = [value, ...runs];
          notify();
          return value._id;
        }
        if (name === "runs:approve") {
          runs = runs.map(value => value._id === args.runId ? { ...value, status: "queued", approvedBy: "user_synthetic", approvedAt: now + 3000 } : value);
          notify();
          return;
        }
        throw new Error("Unexpected synthetic mutation: " + name);
      },
    } as unknown as ConvexReactClient;
    return {
      client, resolve: () => release?.(), mode: (next: string) => { mode = next; notify(); },
      transition: (status: Doc<"runs">["status"]) => {
        runs = runs.map(value => value._id === runId ? { ...value, status, approvedBy: "user_reviewer", approvedAt: now + 1000, claimedBy: status === "running" ? "user_worker" : undefined, result: status === "completed" ? { assertions: [{ step: 1, passed: false }] } : undefined } : value);
        notify();
      },
    };
  });
  const memberships: VisibleMembership[] = removed ? [] : [
    { team: { _id: teamId, _creationTime: 1, name: "Navigation engineering", createdBy: subject }, role },
    { team: { _id: "synthetic_first_other_team" as Id<"teams">, _creationTime: 1, name: "Platform team", createdBy: subject }, role: "developer" },
  ];
  return <>
    <p className="supporting">Synthetic first-visit journey. In-memory records only, no real sign-in or execution.</p>
    <ConvexProvider client={transport.client}>
      <WorkspaceScreen state={override ?? { kind: "ready", memberships }} currentSubject={subject}
        renderOverview={(membership, navigation, openTargets) => <ConnectedTeamOverview membership={membership} locked={navigation.locked} onOpenReports={(id, create) => create ? navigation.openNewReport() : navigation.openReport(id)} onOpenTargets={openTargets} onOpenRuns={navigation.openRun} />}
        renderSettings={(membership, section, onNavigationLockChange) => section === "reports" ? <ConnectedReports membership={membership} onNavigationLockChange={onNavigationLockChange} /> : section === "queue" ? <ConnectedQueue membership={membership} onNavigationLockChange={onNavigationLockChange} /> : section === "runs" ? <ConnectedRuns membership={membership} onNavigationLockChange={onNavigationLockChange} /> : <p>Selected team settings</p>}
      />
    </ConvexProvider>
    <aside aria-label="Synthetic first-visit controls">
      <output aria-label="Journey writes">{writes}</output>
      <button onClick={() => transport.resolve()}>Resolve journey write</button>
      <button onClick={() => transport.transition("queued")}>Mark queued</button>
      <button onClick={() => transport.transition("running")}>Mark running</button>
      <button onClick={() => transport.transition("completed")}>Mark completed</button>
      <button onClick={() => setRole("viewer")}>Demote journey role</button>
      <button onClick={() => setRemoved(true)}>Remove journey memberships</button>
      <button onClick={() => setSubject("user_another")}>Change journey account</button>
      <button onClick={() => setOverride({ kind: "signed_out" })}>Lose journey session</button>
      <button onClick={() => setOverride({ kind: "unavailable" })}>Lose journey connection</button>
      <button onClick={() => setOverride(undefined)}>Restore journey access</button>
      <button onClick={() => transport.mode("error")}>Deny journey queries</button>
      <button onClick={() => transport.mode("loading")}>Reload journey queries</button>
      <button onClick={() => transport.mode("ready")}>Restore journey queries</button>
    </aside>
  </>;
}
