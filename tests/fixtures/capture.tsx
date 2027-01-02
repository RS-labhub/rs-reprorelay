// Synthetic fixture only, never imported by application routes.
import { useState } from "react";
import { ConvexError } from "convex/values";
import { CaptureScreen, type CaptureSave } from "../../src/components/workspace/capture-screen";
import { ReportDetail } from "../../src/components/workspace/report-detail";
import { SettingsFeedback, useSettingsAction } from "../../src/components/workspace/settings-feedback";
import type { VisibleMembership, TeamTargets, ReportDetailData } from "../../src/components/workspace/types";
import type { Id } from "../../convex/_generated/dataModel";

export function CaptureFixture({ scenario }: { scenario: string }) {
  const teamId = "synthetic_capture_team" as Id<"teams">;
  const reportId = "synthetic_capture_report" as Id<"reports">;
  const targetId = "synthetic_capture_target" as Id<"targets">;
  const [role, setRole] = useState<VisibleMembership["role"]>(scenario === "capture-viewer" ? "viewer" : scenario === "capture-developer" ? "developer" : "owner");
  const [enabled, setEnabled] = useState(scenario !== "capture-disabled");
  const [connected, setConnected] = useState(true);
  const [locked, setLocked] = useState(false);
  const [writes, setWrites] = useState(0);
  const [removals, setRemovals] = useState(0);
  const [payload, setPayload] = useState<CaptureSave>();
  const [release, setRelease] = useState<(() => void) | undefined>();
  const action = useSettingsAction(setLocked, "Session captures");
  const membership = { _id: "synthetic_capture_membership", _creationTime: 1, teamId, subject: "user_synthetic", role, team: { _id: teamId, _creationTime: 1, name: "Synthetic capture team", createdBy: "user_synthetic" } } as VisibleMembership;
  const targets: TeamTargets = [{ _id: targetId, _creationTime: 1, teamId, name: "Synthetic navigation", origin: "https://fixture.reprorelay.dev", enabled: true, captureEnabled: enabled, createdBy: "user_synthetic" }];
  const data: ReportDetailData = { report: { _id: reportId, _creationTime: 1, teamId, targetId, title: "Synthetic menu stays closed", description: "Expected the menu to open. This is synthetic fixture data.", createdBy: "user_synthetic" }, runs: [], deletion: { hasRuns: false, hasSessions: false } };
  return <main className="capture-fixture"><h1>Synthetic session capture fixture</h1><div className="capture-fixture-controls"><button type="button" className="button button-secondary" onClick={() => setRole("viewer")}>Simulate role loss</button><button type="button" className="button button-secondary" onClick={() => setConnected(false)}>Simulate connection loss</button><button type="button" className="button button-secondary" onClick={() => setEnabled(false)}>Disable capture externally</button>{release && <button type="button" className="button button-secondary" onClick={release}>Resolve pending save</button>}</div>
    <output aria-label="Capture saves">{writes}</output><output aria-label="Capture deletions">{removals}</output><output aria-label="Navigation locked">{String(locked)}</output>
    <SettingsFeedback action={action} />
    <style>{".capture-fixture{max-width:960px;margin-inline:auto;padding:24px}.capture-fixture-controls{display:flex;flex-wrap:wrap;gap:12px;margin-block:20px}"}</style>
    {action.problem?.denied ? null : <ReportDetail membership={membership} data={data} targets={targets} action={action} requestPlan={async () => { throw new Error("No run may be requested by this fixture"); }} renderCapture={(onBack) => connected ? <CaptureScreen teamId={teamId} reportId={reportId} reportTitle={data.report.title} action={action} onBack={onBack} context={scenario === "capture-loading" ? undefined : { teamId, reportId, targetId, origin: targets[0].origin, canCapture: enabled, canConfigure: role === "owner", receipts: [] }} configure={async (_, next) => { setEnabled(next); }} remove={async () => { setRemovals((count) => count + 1); }} save={async (input) => {
      setWrites((count) => count + 1); setPayload(input);
      if (scenario === "capture-denied") throw new ConvexError("FORBIDDEN");
      if (scenario === "capture-uncertain") throw new Error("synthetic raw provider text must stay hidden");
      if (scenario === "capture-pending") await new Promise<void>((resolve) => setRelease(() => resolve));
      return { captureId: "synthetic_saved_capture" as Id<"captures">, teamId: scenario === "capture-wrong-receipt" ? "synthetic_other_team" as Id<"teams"> : teamId, reportId, expiresAt: Date.now() + 7 * 86400000, state: "quarantined" };
    }} /> : <p role="alert">Synthetic connection lost. Unsaved capture hidden.</p>} />}
    {payload && <details><summary>Synthetic submitted payload</summary><pre aria-label="Synthetic capture payload">{JSON.stringify(payload)}</pre></details>}
  </main>;
}
