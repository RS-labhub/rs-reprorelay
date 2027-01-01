"use client";

import type { Ref } from "react";
import { AppMark } from "@/components/ui/app-mark";
import { Icon } from "@/components/ui/icon";

export function WorkspaceTopbar({ title, toolsRef, navigationOpen, navigationLocked, onChooseWorkspace, onOpenNavigation }: {
  title: string;
  toolsRef: Ref<HTMLDivElement>;
  navigationOpen: boolean;
  navigationLocked: boolean;
  onChooseWorkspace: () => void;
  onOpenNavigation: () => void;
}) {
  return <header className="workspace-topbar" aria-label="Workspace toolbar">
    <button type="button" className="mobile-brand topbar-mobile-brand" aria-label="R's ReproRelay, choose workspace" disabled={navigationLocked} onClick={onChooseWorkspace}><AppMark size={28} /><span>&apos;s ReproRelay</span></button>
    <span className="topbar-page">{title}</span>
    <div className="topbar-tools" ref={toolsRef} />
    <button type="button" className="toolbar-icon-button topbar-navigation-toggle" aria-label="Navigation" title="Open navigation" aria-haspopup="dialog" aria-expanded={navigationOpen} onClick={onOpenNavigation}><Icon name="menu" width={20} height={20} /></button>
  </header>;
}
