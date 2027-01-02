// Synthetic transport for the real reports connector, hooks and deletion subscription timing.
import { useCallback, useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { ConnectedReports } from "../../src/components/workspace/connected-reports";
import type { ReportDetailData, TeamReports, TeamTargets, VisibleMembership } from "../../src/components/workspace/types";
import type { Id } from "../../convex/_generated/dataModel";

const teamId = "synthetic_connected_reports_team" as Id<"teams">;
const targetId = "synthetic_connected_reports_target" as Id<"targets">;
const reportId = "synthetic_connected_reports_report" as Id<"reports">;
const membership: VisibleMembership = { team: { _id: teamId, _creationTime: 1, name: "Synthetic report team", createdBy: "user_owner" }, role: "owner" };
const targets: TeamTargets = [{ _id: targetId, _creationTime: 1, teamId, name: "Synthetic app", origin: "https://fixture.reprorelay.dev", enabled: true, createdBy: "user_owner" }];

export function ConnectedReportsFixture({ scenario }: { scenario: string }) {
  const [locked, setLocked] = useState(false);
  const [writes, setWrites] = useState(0);
  const onLock = useCallback((value: boolean) => setLocked(value), []);
  const [transport] = useState(() => {
    let reports: TeamReports = [{ _id: reportId, _creationTime: 1, teamId, targetId, title: "Synthetic connected bug", description: "Synthetic saved report", createdBy: "user_owner" }];
    let detail: ReportDetailData | undefined = { report: reports[0], runs: [], deletion: { hasRuns: false, hasSessions: false } };
    const history = { teamId, reportId, entries: [], hasMore: false, omittedEntries: false };
    const listeners = new Set<() => void>();
    const publish = () => { for (const listener of listeners) listener(); };
    const client = {
      watchQuery: (reference: Parameters<typeof getFunctionName>[0]) => ({
        localQueryResult: () => {
          const name = getFunctionName(reference);
          if (name === "reports:list") return reports;
          if (name === "targets:list") return targets;
          if (name === "reports:get") { if (!detail) throw new ConvexError("NOT_FOUND"); return detail; }
          if (name === "captures:history") return history;
          throw new Error("Unexpected synthetic read");
        },
        onUpdate: (callback: () => void) => { listeners.add(callback); return () => listeners.delete(callback); },
        journal: () => undefined,
      }),
      connectionState: () => ({ isWebSocketConnected: true }),
      subscribeToConnectionState: () => () => undefined,
      mutation: async (reference: Parameters<typeof getFunctionName>[0], args: { title?: string; description?: string }) => {
        setWrites(count => count + 1);
        if (scenario === "reports-connected-missing") throw new Error("Could not find public function. Synthetic raw provider payload");
        const name = getFunctionName(reference);
        if (name === "reports:update" && detail) {
          reports = [{ ...detail.report, title: args.title!, description: args.description!, revision: (detail.report.revision ?? 0) + 1 }];
          detail = { ...detail, report: reports[0] };
          publish();
          return null;
        }
        if (name === "reports:remove") {
          reports = [];
          detail = undefined;
          publish();
          // Explicitly hold acknowledgement until the test observes the reactive NOT_FOUND state.
          await new Promise<void>(resolve => window.addEventListener("synthetic-acknowledge-report-deletion", () => resolve(), { once: true }));
          return reportId;
        }
        throw new Error("Unexpected synthetic write");
      },
    } as unknown as ConvexReactClient;
    return { client };
  });
  return <><main><h1 id="workspace-title" tabIndex={-1}>Synthetic connected reports</h1><ConvexProvider client={transport.client}><ConnectedReports membership={membership} onNavigationLockChange={onLock} /></ConvexProvider></main><aside aria-label="Synthetic report transport controls"><output aria-label="Connected report writes">{writes}</output><output aria-label="Connected report navigation lock">{String(locked)}</output><button type="button" onClick={() => window.dispatchEvent(new Event("synthetic-acknowledge-report-deletion"))}>Acknowledge synthetic report deletion</button></aside></>;
}
