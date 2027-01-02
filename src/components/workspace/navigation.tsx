"use client";

import { useEffect, useRef } from "react";
import { Icon } from "@/components/ui/icon";
import { AppMark } from "@/components/ui/app-mark";
import { Dropdown } from "@/components/ui/dropdown";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { AccountForm } from "@/app/auth/form";
import { AccountPicture } from "@/components/account-avatar";
import { profileDisclosure } from "./profile-visit";
import type { VisibleMembership, WorkspaceSection } from "./types";

function NavigationContent({ memberships, selectedId, onSelect, accountName, onShowWorkspaces, navigationLocked, onNavigate, section, onSection, settingsAvailable, factoryAvailable, workerAvailable }: {
  memberships: VisibleMembership[];
  selectedId: string;
  onSelect: (id: string) => void;
  accountName: string;
  onShowWorkspaces: () => void;
  navigationLocked: boolean;
  onNavigate?: () => void;
  section: WorkspaceSection | "account";
  onSection: (section: WorkspaceSection) => void;
  settingsAvailable: boolean;
  factoryAvailable?: boolean;
  workerAvailable?: boolean;
}) {
  const selected = memberships.find(({ team }) => team._id === selectedId);
  return <>
    <div className="navigation-brand-row">
      {onNavigate && <button type="button" className="drawer-close" aria-label="Close navigation" onClick={onNavigate}><Icon name="close" /></button>}
      <button type="button" className="brand" disabled={navigationLocked} aria-label="R's ReproRelay, choose workspace" onClick={() => { onShowWorkspaces(); onNavigate?.(); }}><AppMark /><span>&apos;s ReproRelay</span></button>
    </div>
    <div className="team-switcher">
      <label htmlFor={onNavigate ? "mobile-team" : "desktop-team"}>Current team</label>
      <Dropdown id={onNavigate ? "mobile-team" : "desktop-team"} value={selectedId} tone="navigation" size="compact" notice={profileDisclosure} disabled={navigationLocked || !memberships.length} placeholder={memberships.length ? "Choose a team" : "No teams"} onValueChange={(value) => { onSelect(value); onNavigate?.(); }} options={memberships.map(({ team, role }) => ({ value: team._id, label: team.name, description: `${role[0].toUpperCase()}${role.slice(1)}` }))} />
    </div>
    <nav aria-label="Workspace navigation">
      {!selected && <a className="navigation-link" href="/app" aria-current={section === "overview" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onShowWorkspaces(); onNavigate?.(); } }}><Icon name="workspace" />Workspaces</a>}
      {selected && <div className="navigation-group" role="group" aria-label="Selected team">
        <a className="navigation-link" href="#workspace-main" aria-current={section === "overview" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("overview"); onNavigate?.(); } }}><Icon name="workspace" />Overview</a>
        {factoryAvailable && <a className="navigation-link" href="#factory-heading" aria-current={section === "factory" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("factory"); onNavigate?.(); } }}><Icon name="workflow" />Factory</a>}
      {settingsAvailable && <>
        <a className="navigation-link" href="#team-reports" aria-current={section === "reports" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("reports"); onNavigate?.(); } }}><Icon name="report" />Reports</a>
        <a className="navigation-link" href="#approval-queue" aria-current={section === "queue" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("queue"); onNavigate?.(); } }}><Icon name="check" />Approval queue</a>
        <a className="navigation-link" href="#runs-heading" aria-current={section === "runs" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("runs"); onNavigate?.(); } }}><Icon name="history" />Runs</a>
        <div className="navigation-divider" />
        <a className="navigation-link" href="#access-settings" aria-current={section === "access" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("access"); onNavigate?.(); } }}><Icon name="team" />Access settings</a>
        <a className="navigation-link" href="#approved-targets" aria-current={section === "targets" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("targets"); onNavigate?.(); } }}><Icon name="shield" />Approved targets</a>
        <a className="navigation-link" href="#billing-history-heading" aria-current={section === "billing" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("billing"); onNavigate?.(); } }}><Icon name="receipt" />Billing</a>
      </>}
      </div>}
      {workerAvailable && <div className="navigation-group" role="group" aria-label="Operator tools"><p className="navigation-group-label">Operator tools</p><a className="navigation-link" href="#worker-pairing" aria-current={section === "worker" ? "page" : undefined} aria-disabled={navigationLocked || undefined} onClick={(event) => { event.preventDefault(); if (!navigationLocked) { onSection("worker"); onNavigate?.(); } }}><Icon name="shield" />Worker pairing</a></div>}
    </nav>
    <div className="navigation-note"><Icon name="shield" /><p>Human review before browser execution.</p></div>
    <div className="account-area">
      <div className="account-identity">
        <a className="account-link" href={navigationLocked ? undefined : selected ? `/account?team=${encodeURIComponent(selected.team._id)}` : "/account"} aria-current={section === "account" ? "page" : undefined} aria-disabled={navigationLocked || undefined} aria-label={`Account settings for ${accountName}`}>
          <AccountPicture name={accountName} />
          <span className="account-name">{accountName}</span>
          <span className="account-settings-label" role="tooltip">Settings</span>
          <Icon name="arrow" width={15} height={15} />
        </a>
        {selected && <span className="account-role" aria-label={`Role in ${selected.team.name}: ${selected.role}`}>{selected.role}</span>}
      </div>
      <div className="account-actions">
        <AccountForm action="/sign-out" label="Sign out" compact />
        <ThemeToggle />
      </div>
    </div>
  </>;
}

export function WorkspaceNavigation(props: Omit<Parameters<typeof NavigationContent>[0], "onNavigate"> & { open: boolean; onClose: () => void }) {
  const { open, onClose, ...content } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) element?.showModal();
    if (!open && element?.open) element.close();
  }, [open]);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => { if (media.matches) onClose(); };
    media.addEventListener("change", closeOnDesktop);
    return () => media.removeEventListener("change", closeOnDesktop);
  }, [onClose]);
  return <>
    <aside className="desktop-navigation"><NavigationContent {...content} /></aside>
    <dialog ref={dialog} className="navigation-drawer" aria-label="Navigation" onCancel={onClose} onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={(event) => {
      if (event.key !== "Tab") return;
      if (event.currentTarget.querySelector('[role="listbox"]')) return;
      const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], select:not(:disabled)');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <div className="drawer-content">
        <NavigationContent {...content} onNavigate={onClose} />
      </div>
    </dialog>
  </>;
}
