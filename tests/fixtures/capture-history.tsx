// Synthetic session history only. No backend, credentials or browser execution.
import { useState } from "react";
import { ConvexError } from "convex/values";
import type { Id } from "../../convex/_generated/dataModel";
import { CaptureHistory, type CaptureHistoryData, type CaptureContent } from "../../src/components/workspace/capture-history";
import { ReportDetail } from "../../src/components/workspace/report-detail";
import { RecordNavigationContext } from "../../src/components/workspace/record-navigation";
import { SettingsFeedback, useSettingsAction } from "../../src/components/workspace/settings-feedback";
import type { VisibleMembership, ReadState } from "../../src/components/workspace/types";

const teamId = "synthetic_session_team" as Id<"teams">;
const reportId = "synthetic_session_report" as Id<"reports">;
const captureId = "synthetic_session_capture" as Id<"captures">;
const targetId = "synthetic_session_target" as Id<"targets">;
const origin = "https://fixture.reprorelay.dev";
const plan = { version: 1 as const, origin, path: "/navigation", actions: [{ kind: "click" as const, selector: '[data-testid="menu-toggle"]' }, { kind: "assert_text" as const, selector: '[data-testid="panel-status"]', expected: "Open" }] };

export function CaptureHistoryFixture({ scenario }: { scenario: string }) {
  const [role, setRole] = useState<VisibleMembership["role"]>(scenario === "session-viewer" ? "viewer" : scenario === "session-uploader" ? "developer" : "owner");
  const [connected, setConnected] = useState(true);
  const [unshared, setUnshared] = useState(false);
  const [locked, setLocked] = useState(false);
  const [reads, setReads] = useState(0);
  const [shares, setShares] = useState(0);
  const [deletions, setDeletions] = useState(0);
  const [requests, setRequests] = useState(0);
  const [lastRun, setLastRun] = useState("");
  const [release, setRelease] = useState<() => void>();
  const [expiresAt, setExpiry] = useState(() => Date.now() + (scenario === "session-expired" ? -1000 : 7 * 86400000));
  const [state, setState] = useState<"quarantined" | "shared" | "deleted">(scenario === "session-deleted" ? "deleted" : scenario === "session-shared" || scenario === "session-viewer" ? "shared" : "quarantined");
  const [hasRun, setHasRun] = useState(scenario === "session-linked");
  const action = useSettingsAction(setLocked, "Session records");
  const membership: VisibleMembership = { team: { _id: teamId, _creationTime: 1, createdBy: "user_synthetic", name: "Synthetic navigation team with a deliberately long readable name" }, role };
  const data: CaptureHistoryData = {
    teamId: scenario === "session-wrong-team" ? "synthetic_foreign_team" as Id<"teams"> : teamId, reportId,
    hasMore: scenario === "session-window", omittedEntries: scenario === "session-window",
    entries: scenario === "session-empty" || unshared ? [] : [{
      captureId, reportId, origin, format: "reporter_steps", state, createdAt: expiresAt - 7 * 86400000, expiresAt,
      sharedAt: state === "shared" ? 1 : null, deletedAt: state === "deleted" ? 1 : null, deletionReason: state === "deleted" ? "manual" : null,
      canRead: state !== "deleted", canReview: state === "quarantined" && role === "owner", canDelete: role !== "viewer" && state !== "deleted", canRequest: state === "shared" && role !== "viewer",
      linkedRuns: hasRun ? [{ runId: "synthetic_session_run" as Id<"runs">, status: "awaiting_approval" }] : [], hasMoreRuns: scenario === "session-window", omittedRuns: scenario === "session-window",
    }],
  };
  const view: ReadState<CaptureHistoryData> = !connected || scenario === "session-error" ? { kind: "error" } : scenario === "session-loading" ? { kind: "loading" } : { kind: "ready", data };
  const history = <CaptureHistory key={role} membership={membership} reportId={reportId} state={view} action={action} actions={{
    read: async () => {
      setReads(count => count + 1);
      if (scenario === "session-denied") throw new ConvexError("FORBIDDEN");
      if (scenario === "session-read-pending") await new Promise<void>(resolve => setRelease(() => resolve));
      return { teamId: scenario === "session-wrong-content" ? "synthetic_foreign_team" as Id<"teams"> : teamId, reportId, captureId, format: "reporter_steps", state, expiresAt, plan: scenario === "session-wrong-origin" ? { ...plan, origin: "https://other.reprorelay.dev" } : plan } as CaptureContent;
    },
    share: async () => {
      setShares(count => count + 1);
      if (scenario === "session-uncertain") throw new Error("Synthetic private provider payload must stay hidden");
      if (scenario === "session-pending") await new Promise<void>(resolve => setRelease(() => resolve));
      setState("shared");
    },
    remove: async () => { setDeletions(count => count + 1); setState("deleted"); },
    request: async () => { setRequests(count => count + 1); setHasRun(true); return "synthetic_session_run" as Id<"runs">; },
  }} />;
  return <main className="session-fixture"><h1>Synthetic session history fixture</h1><div className="session-fixture-controls"><button type="button" className="button button-secondary" onClick={() => setConnected(false)}>Simulate connection loss</button><button type="button" className="button button-secondary" onClick={() => setRole("viewer")}>Simulate role loss</button><button type="button" className="button button-secondary" onClick={() => setUnshared(true)}>Simulate missing or unshared</button><button type="button" className="button button-secondary" onClick={() => setExpiry(Date.now() - 1000)}>Simulate expiry</button><button type="button" className="button button-secondary" onClick={() => setState("deleted")}>Simulate external deletion</button>{release && <button type="button" className="button button-secondary" onClick={release}>Resolve pending request</button>}</div>
    <output aria-label="Session reads">{reads}</output><output aria-label="Session shares">{shares}</output><output aria-label="Session deletions">{deletions}</output><output aria-label="Session requests">{requests}</output><output aria-label="Navigation locked">{String(locked)}</output><output aria-label="Opened run">{lastRun}</output>
    <SettingsFeedback action={action} />
    <RecordNavigationContext value={{ newReport: false, locked, openReport: () => {}, openNewReport: () => {}, openRun: id => setLastRun(id ?? ""), openQueue: () => {} }}>
      <ReportDetail membership={membership} action={action} targets={[{ _id: targetId, _creationTime: 1, teamId, name: "Synthetic navigation", origin, enabled: false, createdBy: "user_synthetic" }]} data={{ report: { _id: reportId, _creationTime: 1, teamId, targetId, title: "Synthetic navigation panel stays closed", description: "Synthetic saved report. No service or account access.", createdBy: "user_synthetic" }, runs: [], deletion: { hasRuns: false, hasSessions: true } }} requestPlan={async () => { throw new Error("No execution"); }} sessionHistory={history} />
    </RecordNavigationContext>
    <style>{".session-fixture{max-width:960px;margin-inline:auto;padding:24px}.session-fixture-controls{display:flex;flex-wrap:wrap;gap:12px;margin-block:20px}.session-fixture output{margin-inline-end:8px}"}</style>
  </main>;
}
