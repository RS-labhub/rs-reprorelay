"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/ui/icon";
import { TextPanel } from "@/components/ui/text-panel";
import { can, type Permission } from "@/lib/domain/permissions";
import { CopyTeamId } from "./copy-id";
import { CreateTeamForm } from "./create-team-form";
import { RenameTeam } from "./rename-team";
import { WorkspaceNavigation } from "./navigation";
import { WorkspaceTopbar } from "./workspace-topbar";
import { WorkspaceSearch, type SearchPage } from "./workspace-search";
import { ProfileVisit, profileDisclosure } from "./profile-visit";
import { ConnectedTeamActions } from "./connected-settings";
import { OpenTargetsContext } from "./target-navigation";
import { parseWorkspaceLocation } from "@/lib/domain/workspace-location";
import { RecordNavigationContext, type RecordNavigation } from "./record-navigation";
import type { Id } from "../../../convex/_generated/dataModel";
import type { TeamSection, VisibleMembership, WorkspaceScreenProps, WorkspaceSection } from "./types";

const sectionTitles = { factory: "Factory", access: "Access settings", targets: "Approved targets", billing: "Billing", reports: "Reports", queue: "Approval queue", runs: "Runs", worker: "Worker pairing" };
const descriptions = {
  factory: "Follow a bug from report to reviewed evidence and verification.",
  reports: "Report a bug and plan the steps to reproduce it.",
  queue: "Review run requests and see what’s ready to start.",
  runs: "Track runs, inspect evidence and compare results.",
  access: "Manage invitations, team members and their roles.",
  targets: "Choose which applications your team can test.",
  billing: "Review your team’s expenses, allowance and run cost history.",
  worker: "Connect a local worker to one approved run.",
  overview: "Pick up your team’s work or report a new bug.",
};
const overviewGuidance: Record<VisibleMembership["role"], string> = {
  owner: "Invite people to your team or review run requests in Approval queue.",
  admin: "Set up an app in Approved targets or review run requests in Approval queue.",
  developer: "Open Reports to describe a bug and request a run for review.",
  viewer: "Browse bugs in Reports and check results in Runs.",
};
const permissions: { label: string; permission: Permission; detail: string }[] = [
  { label: "Read team records", permission: "read", detail: "View reports, plans and run results." },
  { label: "Report bugs", permission: "report:write", detail: "Save reports and request runs for review." },
  { label: "Execute runs", permission: "run:execute", detail: "Only independently approved plans can run." },
  { label: "Approve runs", permission: "run:approve", detail: "You can’t approve your own request." },
  { label: "Manage targets", permission: "target:manage", detail: "Register or disable apps your team is authorized to test." },
  { label: "Manage team access", permission: "member:manage", detail: "Only owners can invite people, change roles or remove members." },
  { label: "Rename team", permission: "team:rename", detail: "Only owners can change the team name." },
];

function readLocation() {
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  return parseWorkspaceLocation(Object.fromEntries(params));
}

function rememberLocation(id: string, section: WorkspaceSection, record?: { reportId?: string; runId?: string }) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("team", id); else url.searchParams.delete("team");
  if (section !== "overview") url.searchParams.set("tab", section); else url.searchParams.delete("tab");
  if (section !== "worker") url.searchParams.delete("workerRequestId");
  if (id && section === "reports" && record?.reportId) url.searchParams.set("report", record.reportId); else url.searchParams.delete("report");
  if (id && (section === "runs" || section === "queue") && record?.runId) url.searchParams.set("run", record.runId); else url.searchParams.delete("run");
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

export function WorkspaceScreen({ state, currentSubject, createTeam, renameTeam, renderSettings, renderOverview, renderFactory, renderNotifications, renderSearch, renderWorker, initialLocation, initialWorkerRequestId, accountName = "Your account" }: WorkspaceScreenProps) {
  const [topbarTools, setTopbarTools] = useState<HTMLDivElement | null>(null);
  const [initial] = useState(() => initialLocation ?? readLocation());
  const [selectedId, setSelectedId] = useState(initial.team);
  const [selectedByUser, setSelectedByUser] = useState(false);
  const [creating, setCreating] = useState(false);
  const [creationLocked, setCreationLocked] = useState(false);
  const creationLock = useRef(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [section, setSection] = useState<WorkspaceSection>(initialWorkerRequestId !== undefined ? "worker" : initial.section === "worker" ? (renderWorker ? "worker" : "overview") : initial.section === "factory" ? (initial.team && renderFactory ? "factory" : "overview") : initial.team && renderSettings ? initial.section : "overview");
  const [settingsLocked, setSettingsLocked] = useState(false);
  const settingsLock = useRef(false);
  const setSettingsNavigationLock = useCallback((locked: boolean) => { settingsLock.current = locked; setSettingsLocked(locked); }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const memberships: VisibleMembership[] = state.kind === "ready" ? state.memberships.filter((m): m is VisibleMembership => Boolean(m.team)) : [];
  const selected = memberships.find(({ team }) => team._id === selectedId);
  const scope = selected ? `${currentSubject ?? ""}:${selected.team._id}:${selected.role}` : "";
  const [record, setRecord] = useState<{ scope?: string; reportId?: Id<"reports">; runId?: Id<"runs">; newReport: boolean }>({ reportId: initial.reportId as Id<"reports"> | undefined, runId: initial.runId as Id<"runs"> | undefined, newReport: false });
  if (state.kind !== "ready" && record.scope && (record.reportId || record.runId || record.newReport)) {
    setRecord({ scope: "", newReport: false });
  }
  if (state.kind !== "loading" && record.scope !== scope) {
    setRecord(record.scope === undefined && selected ? { ...record, scope } : { scope, newReport: false });
  }
  useEffect(() => {
    if (state.kind === "loading") return;
    rememberLocation(selected?.team._id ?? "", selected || section === "worker" && state.kind === "ready" ? section : "overview", record.scope === scope ? record : undefined);
  }, [state.kind, selected, section, scope, record]);
  const pageTitle = section !== "overview" && (selected || section === "worker") ? sectionTitles[section] : undefined;
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const chooseTeam = (id: string) => {
    if (creationLock.current || settingsLock.current) return;
    setSelectedId(id);
    setRecord({ scope: undefined, newReport: false });
    setSelectedByUser(section !== "worker");
    setCreating(false);
    const next = selected || section === "worker" ? section : "overview";
    setSection(next);
    rememberLocation(id, next);
    const team = memberships.find((m) => m.team._id === id);
    setAnnouncement(team ? `${team.team.name} workspace selected. Your role is ${team.role}.` : "Choose a team to view its workspace.");
  };
  const canCreate = state.kind === "ready" && Boolean(createTeam);
  const showCreateForm = creating && canCreate;
  const openSection = (next: WorkspaceSection) => {
    if (creationLock.current || settingsLock.current) return;
    setSection(next);
    setRecord({ scope, newReport: false });
    rememberLocation(selected?.team._id ?? "", next);
    setCreating(false);
    requestAnimationFrame(() => heading.current?.focus());
  };
  const setNavigationLock = (locked: boolean) => {
    creationLock.current = locked;
    setCreationLocked(locked);
  };
  const showWorkspaces = () => {
    if (creationLock.current || settingsLock.current) return;
    setSelectedId("");
    setRecord({ scope: "", newReport: false });
    rememberLocation("", "overview");
    setCreating(false);
    setSection("overview");
    setAnnouncement("Workspace list opened. Choose a team to view its workspace.");
    requestAnimationFrame(() => heading.current?.focus());
  };
  const navigateRecord = (next: "reports" | "runs" | "queue", value: { reportId?: Id<"reports">; runId?: Id<"runs">; newReport?: boolean }) => {
    if (!selected || creationLock.current || settingsLock.current || !renderSettings) return;
    setRecord({ scope, newReport: false, ...value });
    setSection(next);
    rememberLocation(selected.team._id, next, value);
    setCreating(false);
    const focusId = value.newReport ? "report-target" : next === "reports" && value.reportId ? "saved-report-title" : next === "queue" && value.runId ? "queue-review-heading" : "workspace-title";
    requestAnimationFrame(() => (document.getElementById(focusId) ?? heading.current)?.focus());
  };
  const navigation: RecordNavigation = {
    reportId: record.scope === scope ? record.reportId : undefined,
    runId: record.scope === scope ? record.runId : undefined,
    newReport: record.scope === scope && record.newReport,
    locked: creationLocked || settingsLocked,
    openReport: (reportId) => navigateRecord("reports", { reportId }),
    openNewReport: () => { if (selected && can(selected.role, "report:write")) navigateRecord("reports", { newReport: true }); },
    openRun: (runId) => navigateRecord("runs", { runId }),
    openQueue: (runId) => navigateRecord("queue", { runId }),
  };
  const searchPages: SearchPage[] = [
    { section: "workspaces", label: "All workspaces" },
    ...(selected ? [{ section: "overview" as const, label: "Overview" }] : []),
    ...(selected && renderFactory ? [{ section: "factory" as const, label: "Factory" }] : []),
    ...(selected && renderSettings ? Object.entries(sectionTitles).filter(([key]) => key !== "worker" && key !== "factory").map(([key, label]) => ({ section: key as TeamSection, label })) : []),
    ...(state.kind === "ready" && renderWorker ? [{ section: "worker" as const, label: "Worker pairing" }] : []),
  ];
  const searchProps = { pages: searchPages, disabled: state.kind !== "ready" || creationLocked || settingsLocked, onPage: (next: SearchPage["section"]) => next === "workspaces" ? showWorkspaces() : openSection(next) };

  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#workspace-main">Skip to workspace</a>
      <WorkspaceNavigation memberships={memberships} selectedId={selected?.team._id ?? ""} onSelect={chooseTeam} accountName={accountName} onShowWorkspaces={showWorkspaces} navigationLocked={creationLocked || settingsLocked} open={drawerOpen} onClose={closeDrawer} section={section === "worker" ? "worker" : selected ? section : "overview"} settingsAvailable={Boolean(selected && renderSettings)} factoryAvailable={Boolean(selected && renderFactory)} workerAvailable={state.kind === "ready" && Boolean(renderWorker)} onSection={openSection} />
      <div className="workspace-body">
      <WorkspaceTopbar title={pageTitle ?? (selected ? "Overview" : "Workspaces")} toolsRef={setTopbarTools} navigationOpen={drawerOpen} navigationLocked={creationLocked || settingsLocked} onChooseWorkspace={showWorkspaces} onOpenNavigation={() => setDrawerOpen(true)} />
      {topbarTools && (!selected || showCreateForm) && createPortal(<WorkspaceSearch key={`${currentSubject ?? ""}:${state.kind}`} {...searchProps} />, topbarTools)}
      <main className="workspace-main" id="workspace-main" tabIndex={-1}>
        <div className="workspace-heading">
          {(selected || showCreateForm) && <button type="button" className="workspace-back" disabled={creationLocked || settingsLocked} onClick={showWorkspaces}><Icon name="arrowLeft" />All workspaces</button>}
          <div className="page-header">
          <div><h1 id="workspace-title" ref={heading} tabIndex={-1}>{pageTitle ?? selected?.team.name ?? "Team workspace"}</h1><p>{selected && section === "overview" && renderSettings ? overviewGuidance[selected.role] : pageTitle || selected ? descriptions[section] : "Choose a team to open its workspace."}</p></div>
          {pageTitle && selected && <aside className="section-team" aria-label="Current workspace"><strong>{selected.team.name}</strong><CopyTeamId key={selected.team._id} value={selected.team._id} compact /></aside>}
          {selected?.role === "owner" && renderSettings && section === "overview" && !showCreateForm ? <button type="button" className={renderOverview ? "button button-secondary" : "button button-primary"} disabled={creationLocked || settingsLocked} onClick={() => openSection("access")}><Icon name="plus" />Invite people</button> : canCreate && !selected && !showCreateForm && section !== "worker" && <button ref={createButton} type="button" className="button button-primary" disabled={settingsLocked} onClick={() => { setCreating(true); requestAnimationFrame(() => document.getElementById("team-name")?.focus()); }}><Icon name="plus" />Create team</button>}
          </div>
        </div>
        <p role="status" className="sr-only">{announcement}</p>
        {state.kind === "ready" && !selected && !showCreateForm && section !== "worker" && <p className="supporting workspace-join">Have an invitation? <a href={creationLocked || settingsLocked ? undefined : "/join"} aria-disabled={creationLocked || settingsLocked}>Join a team</a>. Team IDs alone do not grant access.</p>}
        {state.kind === "loading" && <section className="workspace-message" aria-busy="true"><span className="loading-mark" aria-hidden="true" /><h2>Loading your workspace</h2><p role="status">Checking your session and team memberships…</p></section>}
        {state.kind === "signed_out" && <section className="workspace-message"><Icon name="shield" /><h2>Your session needs attention</h2><p>Team data is hidden. Sign in again to confirm your access.</p><a className="button button-primary" href="/sign-in">Sign in again</a></section>}
        {(state.kind === "unavailable" || state.kind === "error") && <section className="workspace-message" role="alert"><Icon name="info" /><h2>{state.kind === "unavailable" ? "Workspace connection unavailable" : "Team data could not be loaded"}</h2><p>{state.kind === "unavailable" ? "Team data is hidden while the connection is unavailable. Check your internet connection, then reload." : "We couldn’t confirm your access. Reload to check your memberships or sign in again."} If the problem continues, ask a team owner for help.</p><a className="button button-secondary" href="/app">Reload workspace</a><p className="supporting">Reloading reads your memberships. It does not start a run.</p></section>}
        {showCreateForm && createTeam && <CreateTeamForm createTeam={createTeam} onNavigationLockChange={setNavigationLock} onCancel={() => { setCreating(false); requestAnimationFrame(() => createButton.current?.focus()); }} onCreated={(id) => { setSelectedId(id); setSection("overview"); rememberLocation(id, "overview"); setCreating(false); setAnnouncement("Team created. You are its owner."); requestAnimationFrame(() => heading.current?.focus()); }} />}
        {state.kind === "ready" && !showCreateForm && <RecordNavigationContext.Provider value={navigation}><VisitBoundary membership={section === "worker" ? undefined : selected} subject={currentSubject} selectedByUser={selectedByUser}>
          {selected && topbarTools && createPortal(<div className="topbar-team-tools" key={`tools:${scope}`}><WorkspaceSearch {...searchProps} renderRecords={renderSettings && renderSearch ? (query, onDone) => renderSearch(selected, query, onDone) : undefined} />{renderNotifications && <NotificationsSlot render={renderNotifications} membership={selected} onNavigationLockChange={setSettingsNavigationLock} />}</div>, topbarTools, `tools:${scope}`)}
          {section === "worker" && renderWorker ? <div key={`worker:${selected?.team._id ?? "none"}`} className="settings-region"><WorkerSlot render={renderWorker} memberships={memberships} onNavigationLockChange={setSettingsNavigationLock} /></div> : !memberships.length ? <section className="workspace-message"><span className="empty-symbol"><Icon name="team" width="28" height="28" /></span><h2>No teams yet</h2><p>Create a team to become its owner, or ask a team owner for a private join code or invitation link.</p><p className="supporting">Signing in does not automatically grant team access.</p></section> : !selected ? <TextPanel id="choose-team-heading" title={selectedId ? "Choose an available team" : "Choose your team"} description={selectedId ? "The selected team is no longer available to your session. Its details have been hidden." : "Only teams you belong to appear here."}>
            <p className="supporting" id="profile-disclosure">{profileDisclosure}</p>
            <div className="team-list">{memberships.map(({ team, role }) => <div className="team-row" key={team._id}><span className="row-symbol"><Icon name="team" /></span><div className="team-row-content"><h3>{team.name}</h3><span className="role-label">{role}</span><code>{team._id}</code></div><button type="button" className="button button-secondary" onClick={() => { chooseTeam(team._id); requestAnimationFrame(() => heading.current?.focus()); }} aria-label={`Open ${team.name} workspace`} aria-describedby="profile-disclosure">Open workspace<Icon name="arrow" /></button></div>)}</div>
          </TextPanel> : section === "factory" && renderFactory ? <div key={`factory:${scope}`} className="settings-region"><FactorySlot render={renderFactory} membership={selected} navigation={navigation} openSection={openSection} /></div> : section !== "overview" && section !== "worker" && section !== "factory" && renderSettings ? <div key={`${currentSubject ?? ""}:${selected.team._id}:${selected.role}:${section}`} className="settings-region"><OpenTargetsContext.Provider value={() => {
            if (creationLock.current || settingsLock.current || !can(selected.role, "target:manage")) return;
            openSection("targets");
          }}><SettingsSlot render={renderSettings} membership={selected} section={section} onNavigationLockChange={setSettingsNavigationLock} /></OpenTargetsContext.Provider></div> : <div key={`${currentSubject ?? ""}:${selected.team._id}:${selected.role}`} className="settings-region workspace-overview">{renderOverview && <OverviewSlot render={renderOverview} membership={selected} navigation={navigation} openTargets={() => openSection("targets")} openBilling={() => openSection("billing")} />}<TeamOverview membership={selected} settingsAvailable={Boolean(renderSettings)} currentSubject={currentSubject} renameTeam={renameTeam} locked={creationLocked || settingsLocked} onNavigationLockChange={setSettingsNavigationLock} /></div>}
        </VisitBoundary></RecordNavigationContext.Provider>}
        <footer className="workspace-footer"><Icon name="shield" /><p>Approvals stay explicit. Browser execution requires a separate, approved run.</p></footer>
      </main>
      </div>
    </div>
  );
}

function VisitBoundary({ membership, subject, selectedByUser, children }: { membership?: VisibleMembership; subject?: string; selectedByUser: boolean; children: React.ReactNode }) {
  if (!membership || !subject || membership.team.createdBy === subject) return children;
  return <ProfileVisit key={`${subject}:${membership.team._id}`} membership={membership} subject={subject} selectedByUser={selectedByUser}>{children}</ProfileVisit>;
}

function SettingsSlot({ render, membership, section, onNavigationLockChange }: { render: NonNullable<WorkspaceScreenProps["renderSettings"]>; membership: VisibleMembership; section: TeamSection; onNavigationLockChange: (locked: boolean) => void }) {
  return render(membership, section, onNavigationLockChange);
}

function OverviewSlot({ render, membership, navigation, openTargets, openBilling }: { render: NonNullable<WorkspaceScreenProps["renderOverview"]>; membership: VisibleMembership; navigation: RecordNavigation; openTargets: () => void; openBilling: () => void }) {
  return render(membership, navigation, openTargets, openBilling);
}

function FactorySlot({ render, membership, navigation, openSection }: { render: NonNullable<WorkspaceScreenProps["renderFactory"]>; membership: VisibleMembership; navigation: RecordNavigation; openSection: (section: WorkspaceSection) => void }) {
  return render(membership, navigation, openSection);
}

function NotificationsSlot({ render, membership, onNavigationLockChange }: { render: NonNullable<WorkspaceScreenProps["renderNotifications"]>; membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  return render(membership, onNavigationLockChange);
}

function WorkerSlot({ render, memberships, onNavigationLockChange }: { render: NonNullable<WorkspaceScreenProps["renderWorker"]>; memberships: VisibleMembership[]; onNavigationLockChange: (locked: boolean) => void }) {
  return render(memberships, onNavigationLockChange);
}

function TeamOverview({ membership, settingsAvailable, currentSubject, renameTeam, locked, onNavigationLockChange }: { membership: VisibleMembership; settingsAvailable: boolean; currentSubject?: string; renameTeam?: WorkspaceScreenProps["renameTeam"]; locked: boolean; onNavigationLockChange: (locked: boolean) => void }) {
  const { team, role } = membership;
  const context = <div className="team-context-content">
    <TextPanel id="team-context-heading" title="Team context" description="The team ID identifies this workspace. Sharing it won’t give anyone access.">
      <dl className="team-details"><div><dt>Team name</dt><dd>{renameTeam && can(role, "team:rename") ? <RenameTeam membership={membership} rename={renameTeam} locked={locked} onNavigationLockChange={onNavigationLockChange} /> : team.name}</dd></div><div><dt>Your role</dt><dd><span className="role-badge">{role}</span></dd></div><div className="team-id-row"><dt>Team ID</dt><dd><CopyTeamId key={team._id} value={team._id} /></dd></div></dl>
    </TextPanel>
    <section className="permission-section" aria-labelledby="permissions-heading">
      <div className="section-heading"><h2 id="permissions-heading">Your team permissions</h2><p>{can(role, "member:manage") ? "As an owner, you decide who can join this team." : "Ask a team owner if you need a different role."}</p></div>
      <div className="table-scroll" role="region" aria-label="Your team permissions" tabIndex={0}><table><caption className="sr-only">Permissions for your {role} membership</caption><thead><tr><th scope="col">Capability</th><th scope="col">Access</th><th scope="col">Scope</th></tr></thead><tbody>{permissions.map(({ label, permission, detail }) => <tr key={permission}><th scope="row">{label}</th><td><span className={`permission-value ${can(role, permission) ? "" : "permission-restricted"}`}>{can(role, permission) ? <><Icon name="check" />Allowed</> : "Not granted"}</span></td><td>{detail}</td></tr>)}</tbody></table></div>
      <p className="supporting implementation-note"><Icon name="info" />{settingsAvailable ? "Approval queues a run. A paired worker must pick it up before a browser starts." : "Only the overview is available here. Reload the workspace to check for other sections."}</p>
    </section>
  </div>;
  return <>
    {context}
    {currentSubject && <ConnectedTeamActions membership={membership} currentSubject={currentSubject} onNavigationLockChange={onNavigationLockChange} />}
  </>;
}
