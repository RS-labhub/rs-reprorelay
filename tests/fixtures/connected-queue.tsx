// Test-only transport adapter for the shipped ConnectedQueue and real Convex React hooks.
// No backend connections, credentials, or application authentication bypass.
import { useCallback, useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { ConnectedQueue } from "../../src/components/workspace/connected-queue";
import type { ApprovalQueueData, VisibleMembership } from "../../src/components/workspace/types";
import type { Id } from "../../convex/_generated/dataModel";

const missing = new Error("Could not find public function for 'runs:queue'. Synthetic raw provider payload must never appear.");
const denied = new Error("FORBIDDEN: Synthetic raw provider payload must never appear.");
const membership: VisibleMembership = { team: { _id: "synthetic_connected_team" as Id<"teams">, _creationTime: 1, name: "Synthetic connected queue", createdBy: "user_owner" }, role: "owner" };
const success: ApprovalQueueData = {
  canManage: true, hasMoreAwaiting: false, hasMoreQueued: false, queued: [],
  awaiting: [{ runId: "synthetic_connected_run" as Id<"runs">, teamId: membership.team._id, status: "awaiting_approval", requestedAt: 1, requestedBy: "user_other", requestedByCurrentUser: false, approvedBy: null, approvedAt: null, report: { title: "Synthetic connected report", description: "Visible only while the query succeeds." }, target: { name: "Synthetic target", origin: "https://fixture.reprorelay.dev", enabled: true }, plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] }, canApprove: true, canCancel: true, approvalBlock: null }],
};

export function ConnectedQueueFixture({ scenario }: { scenario: string }) {
  const [locked, setLocked] = useState(false);
  const onLock = useCallback((next: boolean) => setLocked(next), []);
  const [transport] = useState(() => {
    let result: ApprovalQueueData | Error | undefined = scenario === "queue-connected-missing" ? missing : scenario === "queue-connected-loading" ? undefined : success;
    let mutations = 0;
    const listeners = new Set<() => void>();
    const client = {
      watchQuery: () => ({
        localQueryResult: () => { if (result instanceof Error) throw result; return result; },
        onUpdate: (callback: () => void) => { listeners.add(callback); return () => listeners.delete(callback); },
        journal: () => undefined,
      }),
      mutation: async () => { mutations++; throw new Error("No writes permitted in this synthetic transport."); },
    } as unknown as ConvexReactClient;
    return { client, change: (next: typeof result) => { result = next; for (const listener of listeners) listener(); }, mutationCount: () => mutations };
  });
  return <>
    <p className="supporting">Synthetic connected-query regression fixture. No real sign-in, backend, or browser execution.</p>
    <main style={{ padding: 24 }}><ConvexProvider client={transport.client}><ConnectedQueue membership={membership} onNavigationLockChange={onLock} /></ConvexProvider></main>
    <aside aria-label="Synthetic connected transport controls">
      <button type="button" onClick={() => transport.change(missing)}>Simulate missing function</button>
      <button type="button" onClick={() => transport.change(denied)}>Simulate query denial</button>
      <button type="button" onClick={() => transport.change(undefined)}>Simulate query loading</button>
      <button type="button" onClick={() => transport.change(success)}>Restore queue subscription</button>
      <output aria-label="Connected navigation lock">{locked ? "locked" : "unlocked"}</output>
      <output aria-label="Connected mutation count">{transport.mutationCount()}</output>
    </aside>
  </>;
}
