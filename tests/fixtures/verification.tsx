// Synthetic verification transport only. No live accounts, backend, target requests or paid sessions.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { ConnectedRuns } from "../../src/components/workspace/connected-runs";
import { ConnectedVerification } from "../../src/components/workspace/connected-verification";
import { useSettingsAction, SettingsFeedback } from "../../src/components/workspace/settings-feedback";
import { verificationMessages, type VerificationRequest } from "../../src/components/workspace/verification-section";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { compareVerification, verificationSourceKey } from "../../src/lib/domain/verification";
import type { Id } from "../../convex/_generated/dataModel";
import type { RunHistoryData, VerificationData, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";
import { record } from "./runs";

const teamId = "synthetic_run_team" as Id<"teams">, runId = "synthetic_mismatch" as Id<"runs">;
export function VerificationFixture({ scenario }: { scenario: string }) {
  const initialRole = scenario === "verification-viewer" ? "viewer" : scenario === "verification-developer" ? "developer" : "owner";
  const [memberships, setMemberships] = useState<VisibleMembership[]>([{ team: { _id: teamId, _creationTime: 1, name: "Checkout engineering", createdBy: "user_owner_synthetic" }, role: initialRole }, { team: { _id: "synthetic_other_verification_team" as Id<"teams">, _creationTime: 1, name: "Platform reliability", createdBy: "user_owner_synthetic" }, role: "developer" }]);
  const [override, setOverride] = useState<WorkspaceState>(), [count, setCount] = useState(0), [forbidden, setForbidden] = useState(0);
  const [transport] = useState(() => {
    const run = record(runId, "completed");
    let source: NonNullable<VerificationData["source"]> = { reportId: "synthetic_verification_report" as Id<"reports">, targetId: "synthetic_verification_target" as Id<"targets">, reportTitle: run.run.report!.title, reportDescription: run.run.report!.description, targetName: run.run.target!.name, targetOrigin: run.run.target!.origin, targetEnabled: scenario !== "verification-disabled", requestedBy: run.run.requestedBy, approvedBy: run.run.approvedBy!, approvedAt: run.run.approvedAt!, claimedBy: run.run.claimedBy!, completedAt: run.run.completedAt!, leaseUntil: run.run.leaseUntil!, plan: run.run.plan!, result: { assertions: run.run.observation.assertions! } };
    if (scenario === "verification-passed-source") source = { ...source, result: { assertions: source.result.assertions.map((item) => ({ ...item, passed: true })) } };
    const viewed = scenario === "verification-child" ? record("synthetic_verification_verified", "completed", { passed: true }) : run;
    if (scenario === "verification-child") {
      viewed.run = { ...viewed.run, verificationSourceRunId: runId, plan: { ...source.plan, path: "/fixed" }, requestedAt: source.completedAt + 10_000, approvedAt: source.completedAt + 11_000, completedAt: source.completedAt + 30_000, leaseUntil: source.leaseUntil + 30_000 };
      viewed.events = viewed.events.map((event, index) => ({ ...event, at: viewed.run.requestedAt + index * 1000 }));
      viewed.events.splice(1, 0, { id: "synthetic_verification_relation_event" as Id<"events">, kind: "verification.requested", actor: viewed.run.requestedBy, at: viewed.run.requestedAt });
    }
    const plan = { ...source.plan, path: "/fixed" };
    const comparisons: NonNullable<VerificationData["comparison"]>[] = ["verified", "mismatch", "pending", "execution_failed", "cleanup_failed", "lease_expired", "cancelled", "unavailable"].map((kind) => {
      const id = `synthetic_verification_${kind}` as Id<"runs">;
      const status = kind === "pending" ? "awaiting_approval" : kind === "cancelled" ? "cancelled" : ["execution_failed", "cleanup_failed", "lease_expired"].includes(kind) ? "failed" : "completed";
      const result = { assertions: source.result.assertions.map((item) => ({ ...item, passed: kind === "verified" ? true : item.passed })) };
      const comparison = compareVerification({ sourcePlan: source.plan, sourceResult: source.result, plan, status, result, ...(status === "failed" ? { failureCode: kind } : {}), independentCompletion: true });
      return { runId: id, sourceRunId: runId, status, path: kind === "unavailable" ? null : plan.path, requestedBy: "user_requester_synthetic", approvedBy: status === "awaiting_approval" ? null : "user_admin_synthetic", completedAt: status === "awaiting_approval" ? null : source.completedAt + 30_000, ...(kind === "unavailable" ? { kind: "unavailable", rows: [] } : comparison) };
    });
    let entries = scenario === "verification-empty" ? [] : comparisons.map((item) => ({ runId: item.runId, status: item.status, requestedAt: source.completedAt + 10_000, path: item.path }));
    let state = scenario === "verification-missing" ? "error" : scenario === "verification-loading" ? "loading" : "ready", role = initialRole, runState = "ready", changed = false, writes = 0, forbiddenCalls = 0;
    let release: (() => void) | undefined;
    const listeners = new Set<() => void>(), cache = new Map<string, unknown>();
    const notify = () => { cache.clear(); for (const listener of listeners) listener(); };
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: { teamId: string; runId?: string; status?: string; verificationId?: string }) => ({
        localQueryResult: () => {
          const name = getFunctionName(query), key = `${name}:${JSON.stringify(args)}`;
          if (cache.has(key)) return cache.get(key);
          let data: unknown;
          if (name === "runs:history") {
            const entries: RunHistoryData["entries"] = args.teamId === teamId && args.status === "completed" ? [{ runId: viewed.run.runId, teamId, status: "completed", requestedAt: viewed.run.requestedAt, completedAt: viewed.run.completedAt, reportTitle: viewed.run.report!.title, targetName: viewed.run.target!.name, targetOrigin: viewed.run.target!.origin, observationKind: viewed.run.observation.kind }] : [];
            data = { teamId: args.teamId, status: args.status, entries, hasMore: false };
          } else if (name === "runs:inspect") {
            if (runState === "error") throw new Error("Synthetic raw provider payload must never appear");
            data = viewed;
          } else if (name === "evidence:list") data = { teamId: args.teamId, runId: args.runId, canUpload: role !== "viewer", entries: [], hasMore: false };
          else if (name === "proposals:forRun") data = { teamId: args.teamId, runId: args.runId, entries: [], hasMore: false };
          else if (name === "verification:context") {
            if (state === "error") throw new Error("Synthetic raw provider payload must never appear");
            if (state === "loading") return undefined;
            const block = scenario === "verification-invalid-source" ? "invalid_source" : scenario === "verification-child" ? "child" : role === "viewer" ? "role" : !source.targetEnabled ? "target_disabled" : scenario === "verification-passed-source" ? "source_passed" : null;
            const comparisonId = args.verificationId ?? (scenario === "verification-child" ? viewed.run.runId : undefined);
            const comparison = comparisonId ? comparisons.find((item) => item.runId === comparisonId) ?? null : null;
            data = { teamId: scenario === "verification-foreign" ? "foreign_team" : args.teamId, runId: args.runId, sourceRunId: runId, source: block === "invalid_source" ? null : source, canRequest: block === null, requestBlock: block, entries, hasMore: scenario === "verification-truncated", comparison: comparison && changed ? { ...comparison, kind: "unavailable", rows: [] } : comparison };
          } else throw new Error("Synthetic transport rejects unknown query");
          cache.set(key, data); return data;
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, journal: () => undefined,
      }),
      mutation: async (query: Parameters<typeof getFunctionName>[0], args: VerificationRequest) => {
        if (getFunctionName(query) !== "verification:request") { setForbidden(++forbiddenCalls); throw new Error("Synthetic transport forbids approval, execution and unrelated mutations"); }
        setCount(++writes);
        if (scenario === "verification-pending") await new Promise<void>((resolve) => { release = resolve; });
        if (scenario === "verification-denied") throw new ConvexError("FORBIDDEN");
        if (scenario === "verification-stale" || verificationSourceKey(source) !== verificationSourceKey(args.expectedSource)) throw new ConvexError("VERIFICATION_CHANGED");
        if (args.teamId !== teamId || args.sourceRunId !== runId || !args.reviewedAsNewRun || role === "viewer") throw new ConvexError("FORBIDDEN");
        const id = `synthetic_requested_verification_${writes}` as Id<"runs">;
        entries = [{ runId: id, status: "awaiting_approval", requestedAt: Date.now(), path: args.fixedPath }, ...entries];
        comparisons.unshift({ runId: id, sourceRunId: runId, status: "awaiting_approval", path: args.fixedPath, requestedBy: "user_owner_synthetic", approvedBy: null, completedAt: null, ...compareVerification({ sourcePlan: source.plan, sourceResult: source.result, plan: { ...source.plan, path: args.fixedPath }, status: "awaiting_approval", independentCompletion: false }) });
        notify();
        if (scenario === "verification-uncertain") throw new Error("Synthetic raw provider payload must never appear");
        return id;
      },
    } as unknown as ConvexReactClient;
    return { client, release: () => release?.(), fail: () => { state = "error"; notify(); }, load: () => { state = "loading"; notify(); }, restore: () => { state = "ready"; notify(); }, change: () => { source = { ...source, reportDescription: "Changed synthetic source context." }; changed = true; notify(); }, hideWindow: () => { entries = entries.filter((item) => item.runId !== "synthetic_verification_verified"); notify(); }, demote: () => { role = "viewer"; notify(); }, failRun: () => { runState = "error"; notify(); } };
  });
  if (scenario === "verification-preview") return <><p className="supporting">Isolated synthetic verification preview. No real accounts, backend, target requests or execution.</p><ConvexProvider client={transport.client}><VerificationPreview membership={memberships[0]} /></ConvexProvider></>;
  return <>
    <p className="supporting">Synthetic verification fixture. Mocked original/verification records, memberships and results. No backend sync, application requests or paid execution.</p>
    <ConvexProvider client={transport.client}><WorkspaceScreen key={override?.kind ?? "ready"} state={override ?? { kind: "ready", memberships }} accountName="Alex Morgan Rivera" renderSettings={(membership, _section, onNavigationLockChange) => <ConnectedRuns membership={membership} onNavigationLockChange={onNavigationLockChange} />} /></ConvexProvider>
    <aside aria-label="Synthetic verification controls"><output aria-label="Verification requests">{count}</output><output aria-label="Forbidden verification operations">{forbidden}</output><button onClick={() => transport.release()}>Resolve verification request</button><button onClick={() => transport.fail()}>Fail verification query</button><button onClick={() => transport.load()}>Load verification query</button><button onClick={() => transport.restore()}>Restore verification query</button><button onClick={() => transport.change()}>Change original verification context</button><button onClick={() => transport.hideWindow()}>Remove verification from list window</button><button onClick={() => { transport.demote(); setMemberships((items) => items.map((item) => ({ ...item, role: "viewer" }))); }}>Demote verification role</button><button onClick={() => setMemberships([])}>Remove verification memberships</button><button onClick={() => transport.failRun()}>Fail verification run</button><button onClick={() => setOverride({ kind: "signed_out" })}>Lose verification session</button><button onClick={() => setOverride({ kind: "unavailable" })}>Lose verification connection</button></aside>
  </>;
}
function VerificationPreview({ membership }: { membership: VisibleMembership }) {
  const action = useSettingsAction(undefined, "Verification records", verificationMessages);
  return <main style={{ padding: 24 }}><SettingsFeedback action={action} /><ConnectedVerification membership={membership} runId={runId} action={action} /></main>;
}
