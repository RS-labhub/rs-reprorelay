import { useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import type { VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { WorkerPairing } from "../../src/components/workspace/worker-pairing";

export function WorkerPairingFixture({ scenario }: { scenario: string }) {
  const [memberships, setMemberships] = useState<VisibleMembership[]>(scenario === "worker-empty" ? [] : [
    { team: { _id: "teamfixture" as Id<"teams">, _creationTime: 1, createdBy: "user_synthetic", name: "Checkout engineering" }, role: scenario === "worker-viewer" ? "viewer" : "developer" },
    { team: { _id: "otherteamfixture" as Id<"teams">, _creationTime: 1, createdBy: "user_synthetic", name: "Platform reliability" }, role: scenario === "worker-viewer" ? "viewer" : "admin" },
  ]);
  const [state, setState] = useState<WorkspaceState>();
  const initial = new URLSearchParams(window.location.search).get("workerRequestId") ?? "";
  return <>
    <p className="supporting">Synthetic worker pairing fixture. Authentication and broker responses are mocked. No worker execution.</p>
    <WorkspaceScreen key={state?.kind ?? "ready"} state={state ?? { kind: "ready", memberships }} accountName="Alex Morgan Rivera" initialWorkerRequestId={initial} renderWorker={(visible, onNavigationLockChange) => <WorkerPairing memberships={visible} initialRequestId={initial} onNavigationLockChange={onNavigationLockChange} />} />
    <aside aria-label="Synthetic worker controls"><button onClick={() => setMemberships((current) => current.map((membership) => ({ ...membership, role: "viewer" })))}>Simulate role demotion</button><button onClick={() => setMemberships([])}>Remove all memberships</button><button onClick={() => setState({ kind: "signed_out" })}>Simulate session loss</button><button onClick={() => setState({ kind: "unavailable" })}>Simulate connection loss</button></aside>
  </>;
}
