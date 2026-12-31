"use client";

import { useCallback, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { AppMark } from "@/components/ui/app-mark";
import { TextPanel } from "@/components/ui/text-panel";
import { can, type Permission } from "@/lib/domain/permissions";
import { CopyTeamId } from "./copy-id";
import { CreateTeamForm } from "./create-team-form";
import { WorkspaceNavigation } from "./navigation";
import { OpenTargetsContext } from "./target-navigation";
import type { TeamSection, VisibleMembership, WorkspaceScreenProps, WorkspaceSection } from "./types";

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
];

const sectionTitles = { access: "Access settings", targets: "Approved targets", reports: "Reports", queue: "Approval queue", runs: "Runs", worker: "Worker pairing" };

function readLocation() {
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const team = params.get("team") ?? "";
  const tab = params.get("tab") ?? "";
  const section: WorkspaceSection = Object.hasOwn(sectionTitles, tab) ? tab as WorkspaceSection : "overview";
  return { team: /^[a-zA-Z0-9_-]{1,128}$/.test(team) ? team : "", section };
}

function rememberLocation(id: string, section: WorkspaceSection) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("team", id); else url.searchParams.delete("team");
  if (section !== "overview") url.searchParams.set("tab", section); else url.searchParams.delete("tab");
  if (section !== "worker") url.searchParams.delete("workerRequestId");
  window.history.replaceState(window.history.state, "", url);
}

export function WorkspaceScreen({ state, createTeam, renderSettings, renderWorker, initialWorkerRequestId, accountName = "Your account" }: WorkspaceScreenProps) {
  const [initial] = useState(readLocation);
  const [selectedId, setSelectedId] = useState(initial.team);
  const [creating, setCreating] = useState(false);
  const [creationLocked, setCreationLocked] = useState(false);
  const creationLock = useRef(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [section, setSection] = useState<WorkspaceSection>(initialWorkerRequestId !== undefined ? "worker" : initial.section === "worker" ? (renderWorker ? "worker" : "overview") : initial.team && renderSettings ? initial.section : "overview");
  const [settingsLocked, setSettingsLocked] = useState(false);
  const settingsLock = useRef(false);
  const setSettingsNavigationLock = useCallback((locked: boolean) => { settingsLock.current = locked; setSettingsLocked(locked); }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const memberships: VisibleMembership[] = state.kind === "ready" ? state.memberships.filter((m): m is VisibleMembership => Boolean(m.team)) : [];
  const selected = memberships.find(({ team }) => team._id === selectedId);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const chooseTeam = (id: string) => {
    if (creationLock.current || settingsLock.current) return;
    setSelectedId(id);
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
    rememberLocation("", "overview");
    setCreating(false);
    setSection("overview");
    setAnnouncement("Workspace list opened. Choose a team to view its workspace.");
    requestAnimationFrame(() => heading.current?.focus());
  };

  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#workspace-main">Skip to workspace</a>
      <WorkspaceNavigation memberships={memberships} selectedId={selected?.team._id ?? ""} onSelect={chooseTeam} accountName={accountName} onShowWorkspaces={showWorkspaces} navigationLocked={creationLocked || settingsLocked} open={drawerOpen} onClose={closeDrawer} section={section === "worker" ? "worker" : selected ? section : "overview"} settingsAvailable={Boolean(selected && renderSettings)} workerAvailable={state.kind === "ready" && Boolean(renderWorker)} onSection={openSection} />
      <div className="mobile-bar"><button type="button" className="mobile-brand" aria-label="R's ReproRelay, choose workspace" disabled={creationLocked || settingsLocked} onClick={showWorkspaces}><AppMark size={28} /><span>&apos;s ReproRelay</span></button><button type="button" className="button mobile-navigation-toggle" aria-haspopup="dialog" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}><Icon name="menu" />Navigation</button></div>
      <main className="workspace-main" id="workspace-main" tabIndex={-1}>
        <div className="workspace-heading">
          {(selected || showCreateForm) && <button type="button" className="workspace-back" disabled={creationLocked || settingsLocked} onClick={showWorkspaces}><Icon name="arrowLeft" />All workspaces</button>}
          <div className="page-header">
          <div><h1 ref={heading} tabIndex={-1}>{selected ? selected.team.name : "Team workspace"}</h1><p>{selected && section === "overview" && renderSettings ? overviewGuidance[selected.role] : selected ? "Check your role and what you can do in this team." : "Choose a team to open its workspace."}</p></div>
          {selected?.role === "owner" && renderSettings && section === "overview" && !showCreateForm ? <button type="button" className="button button-primary" disabled={creationLocked || settingsLocked} onClick={() => openSection("access")}><Icon name="plus" />Invite people</button> : canCreate && !showCreateForm && section !== "worker" && (section === "overview" || !selected) && <button ref={createButton} type="button" className="button button-primary" onClick={() => { setCreating(true); requestAnimationFrame(() => document.getElementById("team-name")?.focus()); }}><Icon name="plus" />Create team</button>}
          </div>
        </div>
        <p role="status" className="sr-only">{announcement}</p>
        {state.kind === "ready" && !selected && !showCreateForm && section !== "worker" && <p className="supporting workspace-join">Have an invitation? <a href={creationLocked || settingsLocked ? undefined : "/join"} aria-disabled={creationLocked || settingsLocked}>Join a team</a>. Team IDs alone do not grant access.</p>}
        {state.kind === "loading" && <section className="workspace-message" aria-busy="true"><span className="loading-mark" aria-hidden="true" /><h2>Loading your workspace</h2><p role="status">Checking your session and team memberships…</p></section>}
        {state.kind === "signed_out" && <section className="workspace-message"><Icon name="shield" /><h2>Your session needs attention</h2><p>Team data is hidden. Sign in again to confirm your access.</p><a className="button button-primary" href="/sign-in">Sign in again</a></section>}
        {(state.kind === "unavailable" || state.kind === "error") && <section className="workspace-message" role="alert"><Icon name="info" /><h2>{state.kind === "unavailable" ? "Workspace connection unavailable" : "Team data could not be loaded"}</h2><p>{state.kind === "unavailable" ? "Team data is hidden while the connection is unavailable. Check your internet connection, then reload." : "We couldn’t confirm your access. Reload to check your memberships or sign in again."} If the problem continues, ask a team owner for help.</p><a className="button button-secondary" href="/app">Reload workspace</a><p className="supporting">Reloading reads your memberships. It does not start a run.</p></section>}
        {showCreateForm && createTeam && <CreateTeamForm createTeam={createTeam} onNavigationLockChange={setNavigationLock} onCancel={() => { setCreating(false); requestAnimationFrame(() => createButton.current?.focus()); }} onCreated={(id) => { chooseTeam(id); setCreating(false); setAnnouncement("Team created. You are its owner."); requestAnimationFrame(() => heading.current?.focus()); }} />}
        {state.kind === "ready" && !showCreateForm && <>
          {section === "worker" && renderWorker ? <div key={`worker:${selected?.team._id ?? "none"}`} className="settings-region"><WorkerSlot render={renderWorker} memberships={memberships} onNavigationLockChange={setSettingsNavigationLock} /></div> : !memberships.length ? <section className="workspace-message"><span className="empty-symbol"><Icon name="team" width="28" height="28" /></span><h2>No teams yet</h2><p>Create a team to become its owner, or ask a team owner for a private join code or invitation link.</p><p className="supporting">Signing in does not automatically grant team access.</p></section> : !selected ? <TextPanel id="choose-team-heading" title={selectedId ? "Choose an available team" : "Choose your team"} description={selectedId ? "The selected team is no longer available to your session. Its details have been hidden." : "Only teams you belong to appear here."}>
            <div className="team-list">{memberships.map(({ team, role }) => <div className="team-row" key={team._id}><span className="row-symbol"><Icon name="team" /></span><div className="team-row-content"><h3>{team.name}</h3><span className="role-label">{role}</span><code>{team._id}</code></div><button type="button" className="button button-secondary" onClick={() => { chooseTeam(team._id); requestAnimationFrame(() => heading.current?.focus()); }} aria-label={`Open ${team.name} workspace`}>Open workspace<Icon name="arrow" /></button></div>)}</div>
          </TextPanel> : section !== "overview" && section !== "worker" && renderSettings ? <div key={`${selected.team._id}:${selected.role}:${section}`} className="settings-region"><OpenTargetsContext.Provider value={() => {
            if (creationLock.current || settingsLock.current || !can(selected.role, "target:manage")) return;
            openSection("targets");
            requestAnimationFrame(() => document.getElementById("approved-targets")?.focus());
          }}><SettingsSlot render={renderSettings} membership={selected} section={section} onNavigationLockChange={setSettingsNavigationLock} /></OpenTargetsContext.Provider></div> : <TeamOverview key={selected.team._id} membership={selected} settingsAvailable={Boolean(renderSettings)} />}
        </>}
        <footer className="workspace-footer"><Icon name="shield" /><p>Approvals stay explicit. Browser execution requires a separate, approved run.</p></footer>
      </main>
    </div>
  );
}

function SettingsSlot({ render, membership, section, onNavigationLockChange }: { render: NonNullable<WorkspaceScreenProps["renderSettings"]>; membership: VisibleMembership; section: TeamSection; onNavigationLockChange: (locked: boolean) => void }) {
  return render(membership, section, onNavigationLockChange);
}

function WorkerSlot({ render, memberships, onNavigationLockChange }: { render: NonNullable<WorkspaceScreenProps["renderWorker"]>; memberships: VisibleMembership[]; onNavigationLockChange: (locked: boolean) => void }) {
  return render(memberships, onNavigationLockChange);
}

function TeamOverview({ membership: { team, role }, settingsAvailable }: { membership: VisibleMembership; settingsAvailable: boolean }) {
  return <>
    <TextPanel id="team-context-heading" title="Team context" description="The team ID identifies this workspace. Sharing it won’t give anyone access.">
      <dl className="team-details"><div><dt>Team name</dt><dd>{team.name}</dd></div><div><dt>Your role</dt><dd><span className="role-badge">{role}</span></dd></div><div className="team-id-row"><dt>Team ID</dt><dd><CopyTeamId key={team._id} value={team._id} /></dd></div></dl>
    </TextPanel>
    <section className="permission-section" aria-labelledby="permissions-heading">
      <div className="section-heading"><h2 id="permissions-heading">Your team permissions</h2><p>{can(role, "member:manage") ? "As an owner, you decide who can join this team." : "Ask a team owner if you need a different role."}</p></div>
      <div className="table-scroll" role="region" aria-label="Your team permissions" tabIndex={0}><table><caption className="sr-only">Permissions for your {role} membership</caption><thead><tr><th scope="col">Capability</th><th scope="col">Access</th><th scope="col">Scope</th></tr></thead><tbody>{permissions.map(({ label, permission, detail }) => <tr key={permission}><th scope="row">{label}</th><td><span className={`permission-value ${can(role, permission) ? "" : "permission-restricted"}`}>{can(role, permission) ? <><Icon name="check" />Allowed</> : "Not granted"}</span></td><td>{detail}</td></tr>)}</tbody></table></div>
      <p className="supporting implementation-note"><Icon name="info" />{settingsAvailable ? "Approval queues a run. A paired worker must pick it up before a browser starts." : "Only the overview is available here. Reload the workspace to check for other sections."}</p>
    </section>
  </>;
}
