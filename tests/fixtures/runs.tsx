// Synthetic transport for the shipped connected Runs section and real Convex React query hooks.
// No sign-in bypass, backend connection, credentials, worker, or vendor execution.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { ConnectedRuns } from "../../src/components/workspace/connected-runs";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { inspectObservation, needsAttention, type RunState, type RunHistoryFilter } from "../../src/lib/domain/run-inspection";
import type { RunHistoryData, RunInspectionData, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";
import { observationDocument } from "./run-document";

const teamId = "syntheticrunteam" as Id<"teams">;
const baseTime = Date.UTC(2026, 11, 29, 12);
const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/checkout", actions: [{ kind: "click" as const, selector: '[data-testid="apply"]' }, { kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }, { kind: "assert_text" as const, selector: '[data-testid="shipping"]', expected: "$0" }] };
export function record(id: string, status: RunState, options: { passed?: boolean; failureCode?: string; leaseUntil?: number; invalid?: boolean; teamId?: Id<"teams"> } = {}): RunInspectionData {
  const runId = id as Id<"runs">;
  const result = status === "completed" ? { assertions: [{ step: 1, passed: options.passed ?? false }, { step: 2, passed: true }] } : undefined;
  const run: RunInspectionData["run"] = {
    runId, teamId: options.teamId ?? "synthetic_run_team" as Id<"teams">, status, requestedAt: baseTime, requestedBy: "user_requester_synthetic",
    approvedBy: status === "awaiting_approval" ? null : "user_admin_synthetic", approvedAt: status === "awaiting_approval" ? null : baseTime + 1000,
    claimedBy: ["running", "completed", "failed"].includes(status) ? "user_worker_synthetic" : null,
    leaseUntil: ["running", "completed", "failed"].includes(status) ? options.leaseUntil ?? baseTime + 300_000 : null,
    completedAt: ["completed", "failed", "cancelled"].includes(status) ? baseTime + 5000 : null,
    report: options.invalid ? null : { title: "Synthetic checkout total", description: "Expected one discount. Literal report markup: <b>not HTML</b>." },
    target: options.invalid ? null : { name: "Synthetic checkout", origin: plan.origin, enabled: true }, plan: options.invalid ? null : plan,
    observation: inspectObservation({ status, plan: options.invalid ? null : plan, result, failureCode: options.failureCode }),
  };
  const kinds: RunInspectionData["events"][number]["kind"][] = ["run.requested"];
  if (run.approvedBy) kinds.push("run.approved");
  if (run.claimedBy) kinds.push("run.claimed");
  if (status === "completed") kinds.push("run.completed");
  if (status === "failed") kinds.push(options.failureCode === "lease_expired" ? "run.expired" : "run.failed");
  if (status === "cancelled") kinds.push("run.cancelled");
  return { run, events: kinds.map((kind, index) => ({ id: `${id}_event_${index}` as Id<"events">, kind, actor: kind === "run.requested" ? "user_requester_synthetic" : "user_admin_synthetic", at: baseTime + index * 1000 })), hasMoreEvents: false, omittedEvents: false };
}

export function RunsFixture({ scenario }: { scenario: string }) {
  const [memberships, setMemberships] = useState<VisibleMembership[]>([{ team: { _id: teamId, _creationTime: 1, createdBy: "user_owner_synthetic", name: "Checkout engineering" }, role: scenario.includes("viewer") ? "viewer" : "owner" }, { team: { _id: "synthetic_other_run_team" as Id<"teams">, _creationTime: 1, createdBy: "user_owner_synthetic", name: "Platform reliability" }, role: "developer" }]);
  const [override, setOverride] = useState<WorkspaceState>();
  const [mutationCount, setMutationCount] = useState(0);
  const [transport] = useState(() => {
    const records = [record("synthetic_mismatch", "completed"), record("synthetic_passed", "completed", { passed: true }), record("synthetic_unavailable", "completed", { invalid: true }), record("synthetic_execution", "failed", { failureCode: "execution_failed" }), record("synthetic_cleanup", "failed", { failureCode: "cleanup_failed" }), record("synthetic_expiry", "failed", { failureCode: "lease_expired" }), record("synthetic_running", "running", { leaseUntil: Date.now() + 300_000 }), record("synthetic_elapsed", "running", { leaseUntil: 1 }), record("synthetic_pending", "awaiting_approval"), record("syntheticqueued", "queued"), record("synthetic_cancelled", "cancelled")].map(data => ({ ...data, run: { ...data.run, teamId } }));
    if (scenario === "runs-multiple-mismatches") {
      const multiplePlan = { ...plan, actions: [plan.actions[0], { kind: "assert_text" as const, selector: '[data-testid="navigation"]', expected: "  Navigation\n  <strong>still closed</strong>  " }, { kind: "assert_text" as const, selector: '[data-testid="navigation-status"]', expected: "NavigationReady".repeat(18) }] };
      records[0].run = { ...records[0].run, plan: multiplePlan, observation: inspectObservation({ status: "completed", plan: multiplePlan, result: { assertions: [{ step: 1, passed: false }, { step: 2, passed: false }] } }) };
    }
    let listState = scenario === "runs-missing" ? "error" : scenario === "runs-loading" ? "loading" : "ready";
    let detailState = scenario === "runs-detail-missing" ? "error" : scenario === "runs-detail-loading" ? "loading" : "ready";
    let executionState = scenario === "runs-handoff-denied" ? "error" : scenario === "runs-handoff-loading" ? "loading" : "ready";
    let executionBlock: string | null = scenario === "runs-handoff-viewer" ? "role" : scenario === "runs-handoff-stale" ? "approval_stale" : scenario === "runs-handoff-busy" ? "team_busy" : scenario === "runs-handoff-limit" ? "claim_limit" : scenario === "runs-handoff-budget" ? "budget_exhausted" : scenario === "runs-handoff-pricing" ? "budget_unavailable" : scenario === "runs-handoff-invalid" ? "invalid_context" : null;
    let memberId = "synthetic_summary_member";
    let memberRole = scenario.includes("viewer") ? "viewer" : "owner";
    let memberState = "ready";
    let summaryReport = "synthetic_summary_report";
    let writes = 0;
    const listeners = new Set<() => void>();
    const cache = new Map<string, unknown>();
    const failure = new Error("Synthetic raw provider payload must never appear. Missing or denied runs function.");
    const notify = () => { cache.clear(); for (const listener of listeners) listener(); };
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: { teamId: string; status?: RunHistoryFilter; runId?: string; checkedAt?: number }) => ({
        localQueryResult: () => {
          const key = `${getFunctionName(query)}:${JSON.stringify(args)}`;
          if (cache.has(key)) return cache.get(key);
          if (getFunctionName(query) === "runs:get") {
            const data = records.find(({ run }) => run.runId === args.runId);
            if (detailState === "error" || !data) throw failure;
            if (detailState === "loading") return undefined;
            const result = observationDocument(data.run, summaryReport); cache.set(key, result); return result;
          }
          if (getFunctionName(query) === "teams:members") {
            if (memberState === "error") throw failure;
            if (memberState === "loading") return undefined;
            const result = [{ _id: memberId, _creationTime: 1, teamId: args.teamId, subject: "user_syntheticSummary", role: memberRole }];
            cache.set(key, result); return result;
          }
          if (getFunctionName(query) === "runs:execution") {
            if (executionState === "error") throw failure;
            if (executionState === "loading") return undefined;
            const data = records.find(({ run }) => run.runId === args.runId);
            const result = { teamId: scenario === "runs-handoff-foreign" ? "foreignteam" : args.teamId, runId: args.runId, status: data?.run.status ?? "queued", checkedAt: args.checkedAt, block: executionBlock, canExecute: executionBlock === null };
            cache.set(key, result); return result;
          }
           if (getFunctionName(query) === "evidence:list") {
            const result = { teamId: args.teamId, runId: args.runId, canUpload: false, entries: [], hasMore: false };
            cache.set(key, result);
             return result;
           }
           if (getFunctionName(query) === "verification:context") {
             const result = { teamId: args.teamId, runId: args.runId, sourceRunId: args.runId, source: null, canRequest: false, requestBlock: "invalid_source", entries: [], hasMore: false, comparison: null };
             cache.set(key, result); return result;
           }
          if (getFunctionName(query) === "proposals:forRun") {
            const result = { teamId: args.teamId, runId: args.runId, entries: [], hasMore: false };
            cache.set(key, result);
            return result;
          }
          const detail = getFunctionName(query) === "runs:inspect";
          const state = detail ? detailState : listState;
          if (state === "error") throw failure;
          if (state === "loading") return undefined;
          if (detail) {
            const data = records.find(({ run }) => run.runId === args.runId);
            if (!data) throw new Error("Synthetic missing run");
            const result = { ...data, events: scenario === "runs-no-events" ? [] : data.events, hasMoreEvents: scenario === "runs-truncated", omittedEvents: scenario === "runs-truncated", run: { ...data.run, teamId: scenario === "runs-foreign-detail" ? "foreign_team" : args.teamId } };
            cache.set(key, result);
            return result;
          }
          const entries: RunHistoryData["entries"] = scenario === "runs-empty" || args.teamId !== teamId ? [] : records.filter(({ run }) => (args.status === "needs_attention" ? needsAttention(run.status, run.observation.kind) : run.status === args.status)).map(({ run }) => ({ runId: run.runId, teamId: run.teamId, status: run.status, requestedAt: run.requestedAt, completedAt: run.completedAt, reportTitle: run.report?.title ?? null, targetName: run.target?.name ?? null, targetOrigin: run.target?.origin ?? null, observationKind: run.observation.kind }));
          const result = { teamId: scenario === "runs-foreign-list" ? "foreign_team" : args.teamId, status: args.status, entries, hasMore: scenario === "runs-truncated" };
          cache.set(key, result);
          return result;
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, journal: () => undefined,
      }),
      mutation: async () => { writes++; setMutationCount(writes); throw new Error("Synthetic read-only transport forbids writes"); },
    } as unknown as ConvexReactClient;
    return { client, changeSummaryReference: () => { summaryReport = "changed_summary_report"; notify(); }, replaceMember: () => { memberId = "replacement_summary_member"; notify(); }, members: (state: string) => { memberState = state; notify(); }, writes: () => writes, list: (state: string) => { listState = state; notify(); }, detail: (state: string) => { detailState = state; notify(); }, execution: (state: string) => { executionState = state; notify(); }, demote: () => { memberRole = "viewer"; executionBlock = "role"; notify(); }, handoff: (status: RunState) => { const index = records.findIndex(({ run }) => run.runId === "syntheticqueued"); records[index] = record("syntheticqueued", status, { leaseUntil: Date.now() + 300_000, teamId }); notify(); }, transition: () => { const item = records[0]; item.run = { ...item.run, status: "failed", observation: { kind: "cleanup_failed", assertions: null } }; notify(); } };
  });
  if (scenario === "runs-preview") return <><p className="supporting">Synthetic run inspection component preview. No real authentication, records, or execution.</p><main style={{ padding: 24 }}><ConvexProvider client={transport.client}><ConnectedRuns membership={memberships[0]} /></ConvexProvider></main></>;
  return <>
    <p className="supporting">Synthetic run inspection fixture. Memberships and query responses are mocked. No real authentication, records, or execution.</p>
    <ConvexProvider client={transport.client}><WorkspaceScreen key={override?.kind ?? "ready"} state={override ?? { kind: "ready", memberships }} accountName="Alex Morgan Rivera" renderSettings={(membership) => <ConnectedRuns membership={membership} />} /></ConvexProvider>
    <aside aria-label="Synthetic run controls"><button onClick={() => transport.changeSummaryReference()}>Change summary report reference</button><button onClick={() => transport.replaceMember()}>Replace summary membership</button><button onClick={() => transport.members("error")}>Deny summary membership read</button><button onClick={() => transport.members("loading")}>Pause summary membership read</button><output aria-label="Run mutation count">{mutationCount}</output><button onClick={() => transport.list("error")}>Simulate history error</button><button onClick={() => transport.detail("error")}>Simulate detail error</button><button onClick={() => transport.detail("loading")}>Simulate detail loading</button><button onClick={() => { transport.list("ready"); transport.detail("ready"); }}>Restore run subscriptions</button><button onClick={() => transport.transition()}>Simulate cleanup failure transition</button><button onClick={() => { transport.demote(); setMemberships((items) => items.map((membership) => ({ ...membership, role: "viewer" }))); }}>Simulate role demotion</button><button onClick={() => setMemberships([])}>Remove all memberships</button><button onClick={() => setOverride({ kind: "signed_out" })}>Simulate session loss</button><button onClick={() => setOverride({ kind: "unavailable" })}>Simulate connection loss</button>{scenario.startsWith("runs-handoff") && <><button onClick={() => transport.execution("error")}>Simulate execution error</button><button onClick={() => transport.execution("loading")}>Simulate execution loading</button><button onClick={() => transport.execution("ready")}>Restore execution subscription</button><button onClick={() => transport.handoff("running")}>Record synthetic run claim</button><button onClick={() => transport.handoff("completed")}>Record synthetic completed result</button></>}</aside>
  </>;
}
