import { useState } from "react";
import { createRoot } from "react-dom/client";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { AccountShell } from "../../src/app/account/shell";
import type { Id } from "../../convex/_generated/dataModel";
import type { Membership, WorkspaceState } from "../../src/components/workspace/types";
import { displayName } from "../../src/lib/domain/display-name";
import { Dropdown } from "../../src/components/ui/dropdown";
import { themeBootstrap } from "../../src/lib/ui/theme";
import { SyntheticSettings } from "./settings";
import { SyntheticReports } from "./reports";
import { ConnectedReportsFixture } from "./connected-reports";
import { CaptureFixture } from "./capture";
import { ConnectedCaptureFixture } from "./connected-capture";
import { CaptureHistoryFixture } from "./capture-history";
import { ReplayVideoFixture } from "./replay-video";
import { SyntheticQueue } from "./approval-queue";
import { ConnectedQueueFixture } from "./connected-queue";
import { WorkerPairingFixture } from "./worker-pairing";
import { RunsFixture } from "./runs";
import { RunsUnavailable } from "../../src/components/workspace/runs-section";
import { EvidenceFixture } from "./evidence";
import { ArtifactApprovalFixture } from "./artifact-approval";
import { ProposalsFixture } from "./proposals";
import { VerificationFixture } from "./verification";
import { InvitationsFixture } from "./invitations";
import { TeamLeaveFixture } from "./team-leave";
import { TeamDeleteFixture } from "./team-delete";
import { SessionBoundary } from "../../src/components/session-boundary";
import { AccountForm } from "../../src/app/auth/form";
import { AccountSessionGuard } from "../../src/components/account-session-guard";
import { AccountWidgetsFixture } from "./account-widgets";
import { OverviewFixture } from "./overview";
import { FirstVisitFixture } from "./first-visit";
import { NotificationsFixture } from "./notifications";
import { FactoryFixture } from "./factory";
import { BillingFixture } from "./billing";

const themeScript = document.createElement("script");
themeScript.textContent = themeBootstrap;
document.head.append(themeScript);

const sample = (id: string, name: string, role: Membership["role"]): Membership => ({
  team: { _id: id as Id<"teams">, _creationTime: 1, createdBy: "user_synthetic", name }, role,
});

function Fixture() {
  const scenario = new URLSearchParams(window.location.search).get("scenario") || "ready";
  const [memberships, setMemberships] = useState<Membership[]>(scenario === "empty" ? [] : [
    sample("synthetic_team_checkout_001", "Checkout engineering", scenario === "viewer" ? "viewer" : "developer"),
    sample("synthetic_team_platform_002", "Platform reliability", scenario === "settings-admin" || scenario === "reports-admin" || scenario === "queue-admin" ? "admin" : scenario === "settings-viewer" || scenario === "reports-viewer" || scenario === "queue-viewer" ? "viewer" : scenario === "settings-developer" || scenario === "reports-developer" || scenario === "queue-developer" ? "developer" : "owner"),
  ]);
  const [override, setOverride] = useState<WorkspaceState>();
  const [submissions, setSubmissions] = useState(0);
  const [release, setRelease] = useState<(() => void) | null>(null);
  const [role, setRole] = useState("");
  const [settingsRequests, setSettingsRequests] = useState(0);
  const [releaseSettings, setReleaseSettings] = useState<(() => void) | null>(null);
  const [reportWrites, setReportWrites] = useState(0);
  const [planWrites, setPlanWrites] = useState(0);
  const [lastPlan, setLastPlan] = useState("");
  const [releaseReport, setReleaseReport] = useState<(() => void) | null>(null);
  const [reportTargetEnabled, setReportTargetEnabled] = useState(true);
  const [queueWrites, setQueueWrites] = useState(0);
  const [lastQueueDecision, setLastQueueDecision] = useState("");
  const [releaseQueue, setReleaseQueue] = useState<(() => void) | null>(null);
  const [queueTargetEnabled, setQueueTargetEnabled] = useState(true);
  const [queueRunPresent, setQueueRunPresent] = useState(true);
  const [queueRevision, setQueueRevision] = useState(0);
  const state: WorkspaceState = override ?? (scenario === "loading" ? { kind: "loading" } : scenario === "error" ? { kind: "error" } : scenario === "offline" ? { kind: "unavailable" } : scenario === "signed-out" ? { kind: "signed_out" } : { kind: "ready", memberships });
  if (scenario === "account-widgets") return <AccountWidgetsFixture />;
  if (scenario === "account-session") return <><SessionBoundary /><main><h1>Synthetic session-protected account</h1><AccountForm action="/sign-out" label="Sign out" /></main></>;
  if (scenario === "account-session-guard") return <AccountSessionGuard sessionId="synthetic_session_001"><main><h1>Synthetic private account details</h1><p>Private fixture content</p></main></AccountSessionGuard>;
  if (scenario === "personal-settings") return <AccountShell accountName="Alex Morgan Rivera" memberships={memberships} team="synthetic_team_checkout_001">{name => <p>Synthetic {name} panel</p>}</AccountShell>;
  if (scenario.startsWith("reports-connected")) return <ConnectedReportsFixture scenario={scenario} />;
  if (scenario.startsWith("session-")) return <CaptureHistoryFixture scenario={scenario} />;
  if (scenario.startsWith("video-")) return <ReplayVideoFixture scenario={scenario} />;
  if (scenario.startsWith("capture-connected")) return <ConnectedCaptureFixture scenario={scenario} />;
  if (scenario.startsWith("capture")) return <CaptureFixture scenario={scenario} />;
  if (scenario.startsWith("factory")) return <FactoryFixture scenario={scenario} />;
  if (scenario.startsWith("billing")) return <BillingFixture scenario={scenario} />;
  if (scenario.startsWith("queue-connected-")) return <ConnectedQueueFixture scenario={scenario} />;
  if (scenario.startsWith("overview")) return <OverviewFixture scenario={scenario} />;
  if (scenario.startsWith("first-visit")) return <FirstVisitFixture scenario={scenario} />;
  if (scenario.startsWith("notifications")) return <NotificationsFixture scenario={scenario} />;
  if (scenario.startsWith("worker")) return <WorkerPairingFixture scenario={scenario} />;
  if (scenario.startsWith("runs")) return <RunsFixture scenario={scenario} />;
  if (scenario.startsWith("evidence")) return <EvidenceFixture scenario={scenario} />;
  if (scenario.startsWith("artifact-")) return <ArtifactApprovalFixture scenario={scenario} />;
  if (scenario.startsWith("proposals")) return <ProposalsFixture scenario={scenario} />;
  if (scenario.startsWith("verification")) return <VerificationFixture scenario={scenario} />;
  if (scenario.startsWith("invitation")) return <InvitationsFixture scenario={scenario} />;
  if (scenario.startsWith("leave-")) return <TeamLeaveFixture scenario={scenario} />;
  if (scenario.startsWith("delete-")) return <TeamDeleteFixture scenario={scenario} />;
  if (scenario === "dropdown") return <main style={{ maxWidth: 360, padding: 24 }}><label htmlFor="sample-role">Sample role</label><Dropdown id="sample-role" value={role} onValueChange={setRole} placeholder="Choose a role" aria-describedby="sample-role-hint" aria-invalid options={[{ value: "developer", label: "Developer" }, { value: "admin", label: "Admin", description: "Unavailable in this synthetic example", disabled: true }, { value: "viewer", label: "Viewer" }]} /><p id="sample-role-hint">Synthetic component example, no membership changes.</p><output aria-label="Selected role">{role}</output></main>;
  return <>
    <div style={{ padding: "6px 16px", background: "var(--surface-subtle)", color: "var(--ink-secondary)", fontSize: 13 }}>
      Synthetic UI test fixture. No authentication, real team records, or vendor execution.
    </div>
    <WorkspaceScreen key={state.kind} state={state} accountName={displayName(scenario === "long-account" ? { firstName: "Alexandria Dominique", lastName: "Morgan Rivera-Williams" } : { firstName: "Alex", lastName: "Morgan Rivera" })} createTeam={async (name) => {
      setSubmissions((n) => n + 1);
      if (scenario === "create-failed") throw new Error("synthetic raw provider payload must never appear");
      if (scenario === "create-pending") await new Promise<void>((resolve) => setRelease(() => resolve));
      const id = "synthetic_created_team_003";
      setMemberships((current) => [...current, sample(id, name, "owner")]);
      return id;
    }} renderSettings={scenario.startsWith("settings") || scenario.startsWith("reports") || scenario.startsWith("queue") ? (membership, section, onNavigationLockChange) => section === "runs" ? <RunsUnavailable /> : section === "reports" ? <SyntheticReports membership={membership} scenario={scenario} targetEnabled={reportTargetEnabled} onNavigationLockChange={onNavigationLockChange} write={async (kind, payload) => { if (kind === "report") setReportWrites((count) => count + 1); else { setPlanWrites((count) => count + 1); setLastPlan(JSON.stringify(payload)); } if (scenario === `reports-${kind === "report" ? "create" : "plan"}-pending`) await new Promise<void>((resolve) => setReleaseReport(() => resolve)); }} /> : section === "queue" ? <SyntheticQueue membership={membership} scenario={scenario} targetEnabled={queueTargetEnabled} runPresent={queueRunPresent} revision={queueRevision} onNavigationLockChange={onNavigationLockChange} write={async (decision, runId) => { setQueueWrites((count) => count + 1); setLastQueueDecision(JSON.stringify({ decision, runId })); if (scenario === `queue-${decision}-pending`) await new Promise<void>((resolve) => setReleaseQueue(() => resolve)); }} /> : <SyntheticSettings membership={membership} section={section} scenario={scenario} onNavigationLockChange={onNavigationLockChange} request={async () => { setSettingsRequests((count) => count + 1); if (scenario === "settings-pending") await new Promise<void>((resolve) => setReleaseSettings(() => resolve)); }} onSelfChange={(next) => setMemberships((current) => next ? current.map((m) => m.team?._id === membership.team._id ? { ...m, role: next } : m) : current.filter((m) => m.team?._id !== membership.team._id))} /> : undefined} />
    <aside aria-label="Synthetic fixture controls" style={{ padding: "16px", borderTop: "1px solid var(--border)" }}>
      <output aria-label="Create requests">{submissions}</output>
      <output aria-label="Settings requests">{settingsRequests}</output>
      <output aria-label="Report saves">{reportWrites}</output>
      <output aria-label="Plan requests">{planWrites}</output>
      <output aria-label="Last synthetic plan" hidden>{lastPlan}</output>
      <output aria-label="Queue mutation count">{queueWrites}</output>
      <output aria-label="Last synthetic queue decision" hidden>{lastQueueDecision}</output>
      <button type="button" data-testid="resolve-queue-decision" onClick={() => releaseQueue?.()}>Resolve queue decision</button>
      <button type="button" data-testid="disable-queue-target" onClick={() => setQueueTargetEnabled(false)}>Disable queue target</button>
      <button type="button" onClick={() => setQueueTargetEnabled(true)}>Enable queue target</button>
      <button type="button" data-testid="remove-queue-run" onClick={() => setQueueRunPresent(false)}>Simulate queue run claimed elsewhere</button>
      <button type="button" onClick={() => setQueueRevision((value) => value + 1)}>Replace synthetic review context</button>
      <button type="button" onClick={() => releaseReport?.()}>Resolve report write</button>
      <button type="button" onClick={() => setReportTargetEnabled(false)}>Disable report target</button>
      <button type="button" onClick={() => setReportTargetEnabled(true)}>Enable report target</button>
      <button type="button" onClick={() => releaseSettings?.()}>Resolve settings change</button>
      <button type="button" onClick={() => setMemberships((current) => current.map((m) => ({ ...m, role: "viewer" })))}>Simulate role demotion</button>
      <button type="button" onClick={() => setMemberships([])}>Remove all memberships</button>
      <button type="button" onClick={() => setMemberships((m) => m.slice(1))}>Simulate membership removal</button>
      <button type="button" onClick={() => setOverride({ kind: "signed_out" })}>Simulate session loss</button>
      <button type="button" onClick={() => release?.()}>Resolve creation</button>
      <button type="button" onClick={() => setMemberships([sample("synthetic_long_" + "x".repeat(100), "A very long team name for a developer group investigating international checkout", "admin")])}>Load long team</button>
    </aside>
  </>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);
