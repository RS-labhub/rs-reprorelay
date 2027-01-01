// Synthetic in-memory transport, with no live identity, backend, storage or run writes.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import type { Id } from "../../convex/_generated/dataModel";
import { ConnectedNotifications } from "../../src/components/workspace/notifications";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { useRecordNavigation } from "../../src/components/workspace/record-navigation";
import type { NotificationData, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";

const teamId = "synthetic_notification_team" as Id<"teams">;
const otherTeamId = "synthetic_notification_other" as Id<"teams">;
const membership: VisibleMembership = { team: { _id: teamId, _creationTime: 1, name: "Synthetic panel team", createdBy: "user_synthetic" }, role: "developer" };

function RunDestination() {
  const navigation = useRecordNavigation();
  return <p role="status">Exact synthetic run: {navigation?.runId ?? "none"}</p>;
}

export function NotificationsFixture({ scenario }: { scenario: string }) {
  const [access, setAccess] = useState("ready");
  const [subject, setSubject] = useState("user_synthetic");
  const [role, setRole] = useState<VisibleMembership["role"]>(scenario.includes("viewer") ? "viewer" : "developer");
  const [transport] = useState(() => {
    let mode = scenario.includes("loading") ? "loading" : scenario === "notifications-error" ? "error" : "ready";
    let writes = 0;
    let lastFunction = "";
    let release: (() => void) | undefined;
    const listeners = new Set<() => void>();
    const cache = new Map<string, NotificationData>();
    const entries: NotificationData["entries"] = scenario.includes("empty") ? [] : ["assertion_mismatch", "execution_failed", "cleanup_failed", "lease_expired"].map((kind, index) => ({
      id: `synthetic_notification_${index}` as Id<"notifications">, runId: `synthetic_issue_run_${index}` as Id<"runs">, kind: kind as NotificationData["entries"][number]["kind"],
      reportTitle: index === 0 && scenario.includes("long") ? "Synthetic navigation panel <script>literal text</script> with an extremely long report title and Unbroken".concat("Panel".repeat(60)) : `Synthetic panel issue ${index + 1}`,
      targetName: "Synthetic navigation app", recordedAt: Date.UTC(2027, 0, 1, 10, index), read: index === 3,
    }));
    const publish = () => { cache.clear(); for (const listener of listeners) listener(); };
    const client = {
      watchQuery: (reference: Parameters<typeof getFunctionName>[0], args: { teamId: Id<"teams"> }) => ({
        localQueryResult: () => {
          if (getFunctionName(reference) !== "notifications:list") throw new Error("Unexpected synthetic notification query");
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
    return { client, count: () => writes, last: () => lastFunction, release: () => release?.(), change: (value: string) => { mode = value; publish(); } };
  });
  const [, refresh] = useState(0);
  const state: WorkspaceState = access === "removed" ? { kind: "ready", memberships: [] } : access === "offline" ? { kind: "unavailable" } : access === "signed_out" ? { kind: "signed_out" } : { kind: "ready", memberships: [{ ...membership, role }, { team: { ...membership.team, _id: otherTeamId, name: "Synthetic other team" }, role: "viewer" }] };
  return <ConvexProvider client={transport.client}>
    <div className="fixture-controls" aria-label="Synthetic notification controls">
      <button onClick={() => setAccess("removed")}>Remove membership</button><button onClick={() => setAccess("offline")}>Lose connection</button><button onClick={() => setAccess("signed_out")}>End session</button><button onClick={() => setRole("viewer")}>Become viewer</button><button onClick={() => setSubject("user_other")}>Change account</button><button onClick={() => transport.change("error")}>Fail notification query</button><button onClick={() => { transport.release(); refresh(value => value + 1); }}>Resolve notification save</button><button onClick={() => refresh(value => value + 1)}>Inspect write count</button><output aria-label="Notification writes">{transport.count()}</output><output aria-label="Last notification write">{transport.last()}</output>
    </div>
    <WorkspaceScreen currentSubject={subject} state={state} initialLocation={{ team: teamId, section: "overview" }} renderNotifications={(member, lock) => <ConnectedNotifications membership={member} onNavigationLockChange={lock} />} renderSettings={() => <RunDestination />} />
  </ConvexProvider>;
}
