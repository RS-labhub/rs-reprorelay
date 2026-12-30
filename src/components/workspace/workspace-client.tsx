"use client";

import { Component, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useConvexAuth, useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { WorkspaceScreen } from "./workspace-screen";
import { displayName } from "@/lib/domain/display-name";
import { ConnectedSettings } from "./connected-settings";
import { ConnectedReports } from "./connected-reports";
import { ConnectedQueue } from "./connected-queue";
import { WorkerPairing } from "./worker-pairing";
import { ConnectedRuns } from "./connected-runs";

class TeamQueryBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <WorkspaceScreen state={{ kind: "error" }} /> : this.props.children;
  }
}

export function WorkspaceClient({ initialWorkerRequestId }: { initialWorkerRequestId?: string }) {
  const { user, loading } = useAuth();
  const auth = useConvexAuth();
  const connection = useConvexConnectionState();
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setStalled(true), 12000);
    return () => window.clearTimeout(timeout);
  }, []);
  if (!loading && !user) return <WorkspaceScreen key="signed-out" state={{ kind: "signed_out" }} />;
  if (!connection.isWebSocketConnected && (connection.hasEverConnected || stalled)) return <WorkspaceScreen key="unavailable" state={{ kind: "unavailable" }} />;
  if (loading || auth.isLoading) return <WorkspaceScreen key="loading" state={{ kind: stalled ? "error" : "loading" }} />;
  if (!auth.isAuthenticated) return <WorkspaceScreen key="denied" state={{ kind: "signed_out" }} />;
  return <TeamQueryBoundary key={user?.id}><TeamWorkspace accountName={displayName(user)} currentSubject={user!.id} initialWorkerRequestId={initialWorkerRequestId} /></TeamQueryBoundary>;
}

function TeamWorkspace({ accountName, currentSubject, initialWorkerRequestId }: { accountName: string; currentSubject: string; initialWorkerRequestId?: string }) {
  const memberships = useQuery(api.teams.mine, {});
  const create = useMutation(api.teams.create);
  return <WorkspaceScreen state={memberships === undefined ? { kind: "loading" } : { kind: "ready", memberships }} accountName={accountName} createTeam={async (name) => create({ name })} initialWorkerRequestId={initialWorkerRequestId} renderWorker={(memberships, onNavigationLockChange) => <WorkerPairing memberships={memberships} initialRequestId={initialWorkerRequestId} onNavigationLockChange={onNavigationLockChange} />} renderSettings={(membership, section, onNavigationLockChange) => section === "reports" ? <ConnectedReports membership={membership} onNavigationLockChange={onNavigationLockChange} /> : section === "queue" ? <ConnectedQueue membership={membership} onNavigationLockChange={onNavigationLockChange} /> : section === "runs" ? <ConnectedRuns membership={membership} onNavigationLockChange={onNavigationLockChange} /> : <ConnectedSettings membership={membership} section={section} currentSubject={currentSubject} onNavigationLockChange={onNavigationLockChange} />} />;
}
