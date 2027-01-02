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
import { ConnectedTeamOverview } from "./connected-overview";
import { ConnectedFactory } from "./connected-factory";
import { ConnectedNotifications } from "./notifications";
import { ConnectedSearchResults } from "./workspace-search";
import type { WorkspaceLocation } from "@/lib/domain/workspace-location";

class TeamQueryBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <WorkspaceScreen state={{ kind: "error" }} /> : this.props.children;
  }
}

export function WorkspaceClient({ initialWorkerRequestId, initialLocation }: { initialWorkerRequestId?: string; initialLocation?: WorkspaceLocation }) {
  const { user, loading } = useAuth();
  const auth = useConvexAuth();
  const connection = useConvexConnectionState();
  const [stalled, setStalled] = useState(false);
  const [entry, setEntry] = useState({ location: initialLocation, subject: user?.id });
  const accessLost = !loading && !user || !connection.isWebSocketConnected && (connection.hasEverConnected || stalled) || !loading && !auth.isLoading && !auth.isAuthenticated;
  if (entry.location && (accessLost || entry.subject && user?.id && entry.subject !== user.id)) {
    setEntry({ location: undefined, subject: user?.id });
  } else if (!entry.subject && user?.id) {
    setEntry({ ...entry, subject: user.id });
  }
  useEffect(() => {
    const timeout = window.setTimeout(() => setStalled(true), 12000);
    return () => window.clearTimeout(timeout);
  }, []);
  if (!loading && !user) return <WorkspaceScreen key="signed-out" state={{ kind: "signed_out" }} />;
  if (!connection.isWebSocketConnected && (connection.hasEverConnected || stalled)) return <WorkspaceScreen key="unavailable" state={{ kind: "unavailable" }} />;
  if (loading || auth.isLoading) return <WorkspaceScreen key="loading" state={{ kind: stalled ? "error" : "loading" }} />;
  if (!auth.isAuthenticated) return <WorkspaceScreen key="denied" state={{ kind: "signed_out" }} />;
  return <TeamQueryBoundary key={user?.id}><TeamWorkspace accountName={displayName(user)} accountEmail={user?.emailVerified ? user.email : undefined} currentSubject={user!.id} initialWorkerRequestId={initialWorkerRequestId} initialLocation={entry.location} /></TeamQueryBoundary>;
}

function TeamWorkspace({ accountName, accountEmail, currentSubject, initialWorkerRequestId, initialLocation }: { accountName: string; accountEmail?: string; currentSubject: string; initialWorkerRequestId?: string; initialLocation?: WorkspaceLocation }) {
  const memberships = useQuery(api.teams.mine, {});
  const create = useMutation(api.teams.create);
  const rename = useMutation(api.teams.rename);
  return <WorkspaceScreen currentSubject={currentSubject} state={memberships === undefined ? { kind: "loading" } : { kind: "ready", memberships }} accountName={accountName} initialLocation={initialLocation} createTeam={async (name) => create({ name })} renameTeam={rename} initialWorkerRequestId={initialWorkerRequestId} renderSearch={(membership, query, onDone) => <ConnectedSearchResults membership={membership} query={query} onDone={onDone} />} renderNotifications={(membership, onNavigationLockChange) => <ConnectedNotifications membership={membership} onNavigationLockChange={onNavigationLockChange} />} renderOverview={(membership, navigation, openTargets, openBilling) => <ConnectedTeamOverview membership={membership} locked={navigation.locked} onOpenReports={(id, create) => create ? navigation.openNewReport() : navigation.openReport(id)} onOpenTargets={openTargets} onOpenRuns={navigation.openRun} onOpenBilling={openBilling} />} renderFactory={(membership, navigation, openSection) => <ConnectedFactory membership={membership} navigation={navigation} openSection={openSection} workerAvailable />} renderWorker={(memberships, onNavigationLockChange) => <WorkerPairing memberships={memberships} initialRequestId={initialWorkerRequestId} onNavigationLockChange={onNavigationLockChange} />} renderSettings={(membership, section, onNavigationLockChange) => section === "reports" ? <ConnectedReports membership={membership} onNavigationLockChange={onNavigationLockChange} /> : section === "queue" ? <ConnectedQueue membership={membership} onNavigationLockChange={onNavigationLockChange} /> : section === "runs" ? <ConnectedRuns membership={membership} onNavigationLockChange={onNavigationLockChange} /> : <ConnectedSettings account={{ name: accountName, email: accountEmail }} membership={membership} section={section} currentSubject={currentSubject} onNavigationLockChange={onNavigationLockChange} />} />;
}
