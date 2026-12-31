"use client";

import { useCallback, useState, type ReactNode } from "react";
import { AppMark } from "@/components/ui/app-mark";
import { Icon } from "@/components/ui/icon";
import { WorkspaceNavigation } from "@/components/workspace/navigation";
import type { Membership, VisibleMembership, WorkspaceSection } from "@/components/workspace/types";

const sections = ["Profile", "Security", "Sessions"] as const;
type Props = { accountName: string; team?: string; memberships?: Membership[]; children: (section: typeof sections[number]) => ReactNode };

export function AccountShell({ accountName, memberships, team, children }: Props) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const visible = (memberships ?? []).filter((item): item is VisibleMembership => Boolean(item.team));
  const selected = visible.find(item => item.team._id === team);
  const go = (id = "", tab: WorkspaceSection = "overview") => {
    const params = new URLSearchParams();
    if (id) params.set("team", id);
    if (tab !== "overview") params.set("tab", tab);
    window.location.assign(params.size ? `/app?${params}` : "/app");
  };
  return <div className="workspace-shell personal-settings">
    <a className="skip-link" href="#workspace-main">Skip to account settings</a>
    <WorkspaceNavigation memberships={visible} selectedId={selected?.team._id ?? ""} onSelect={id => go(id)} accountName={accountName}
      onShowWorkspaces={() => go()} navigationLocked={false} open={open} onClose={close} section="account"
      settingsAvailable={Boolean(selected)} workerAvailable={Boolean(memberships)} onSection={tab => go(selected?.team._id, tab)} />
    <div className="mobile-bar">
      <button type="button" className="mobile-brand" aria-label="R's ReproRelay, choose workspace" onClick={() => go()}><AppMark size={28} /><span>&apos;s ReproRelay</span></button>
      <button type="button" className="button mobile-navigation-toggle" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="menu" />Navigation</button>
    </div>
    <main className="workspace-main" id="workspace-main" tabIndex={-1}>
      <div className="workspace-heading">
        <a className="workspace-back" href="/app"><Icon name="arrowLeft" />All workspaces</a>
        <div className="page-header"><div><h1>Account settings</h1><p>Manage your personal profile, security and active sessions across workspaces.</p></div></div>
      </div>
      {sections.map(name => <section key={name} className="text-panel personal-widget" aria-label={name}><h2>{name}</h2>{children(name)}</section>)}
    </main>
  </div>;
}
