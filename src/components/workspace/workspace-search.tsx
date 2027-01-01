"use client";

import { Component, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Icon } from "@/components/ui/icon";
import { runStateLabels, type RunState } from "@/lib/domain/run-inspection";
import { validRunHistory } from "./run-history";
import { useRecordNavigation } from "./record-navigation";
import { useToolbarPopover } from "./toolbar-popover";
import type { VisibleMembership, WorkspaceSection } from "./types";

export type SearchPage = { section: WorkspaceSection | "workspaces"; label: string };
export type SearchRecordsRenderer = (query: string, onDone: () => void) => ReactNode;
const subscribePlatform = () => () => {};
const applePlatform = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);

export function WorkspaceSearch({ pages, disabled, onPage, renderRecords }: {
  pages: SearchPage[];
  disabled: boolean;
  onPage: (section: SearchPage["section"]) => void;
  renderRecords?: SearchRecordsRenderer;
}) {
  const [query, setQuery] = useState("");
  const apple = useSyncExternalStore(subscribePlatform, applePlatform, () => false);
  const input = useRef<HTMLInputElement>(null);
  const restoringFocus = useRef(false);
  const id = useId();
  const { anchor, panel, open, position, onToggle } = useToolbarPopover(560);
  const term = query.trim().toLocaleLowerCase();
  const matching = pages.filter(page => page.label.toLocaleLowerCase().includes(term));
  const close = () => { panel.current?.hidePopover(); setQuery(""); };
  const closeAndFocus = () => { close(); restoringFocus.current = true; input.current?.focus(); restoringFocus.current = false; };
  const show = () => { if (!disabled && window.matchMedia("(min-width: 768px)").matches) { position(); panel.current?.showPopover(); } };
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnMobile = () => { if (!desktop.matches) { panel.current?.hidePopover(); setQuery(""); } };
    const onShortcut = (event: KeyboardEvent) => {
      if (disabled || !desktop.matches || event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "x" || document.querySelector("dialog[open]")) return;
      const editable = event.composedPath().some(node => node instanceof HTMLElement && (node.isContentEditable || node.matches("input, textarea, select, [role='textbox'], [role='combobox'], [role='searchbox']")));
      if (editable || !anchor.current?.getClientRects().length) return;
      event.preventDefault();
      position(); panel.current?.showPopover(); input.current?.focus();
    };
    desktop.addEventListener("change", closeOnMobile);
    document.addEventListener("keydown", onShortcut);
    return () => { desktop.removeEventListener("change", closeOnMobile); document.removeEventListener("keydown", onShortcut); };
  }, [disabled, anchor, panel, position]);
  return <div className="workspace-search" ref={anchor}>
    <div className="topbar-search-field" onClick={() => { if (!disabled) input.current?.focus(); }}><Icon name="search" width={16} height={16} /><input ref={input} type="search" role="combobox" aria-haspopup="dialog" aria-autocomplete="none" aria-keyshortcuts={apple ? "Meta+X" : "Control+X"} aria-label="Search workspace" placeholder="Search…" maxLength={160} autoComplete="off" spellCheck={false} disabled={disabled} value={query} aria-expanded={open} aria-controls={id} onFocus={() => { if (!restoringFocus.current) show(); }} onClick={show} onChange={event => { setQuery(event.target.value); show(); }} onKeyDown={event => {
      if (event.key === "ArrowDown") { event.preventDefault(); show(); panel.current?.querySelector<HTMLButtonElement>(".search-result:not(:disabled)")?.focus(); }
      if (event.key === "Escape") { event.preventDefault(); close(); }
    }} /><kbd className="search-shortcut" aria-hidden="true"><span>{apple ? "⌘" : "Ctrl"}</span><span>X</span></kbd></div>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-modal="false" className="toolbar-popover workspace-search-results" aria-label="Workspace search results" onToggle={event => { onToggle(event); if (event.newState === "closed") setQuery(""); }} onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); closeAndFocus(); }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(".search-result:not(:disabled)")];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "ArrowUp" && index <= 0) { input.current?.focus(); return; }
      buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    }}>
      <div className="search-results-heading"><strong>Find in this workspace</strong><button type="button" className="toolbar-icon-button" aria-label="Close search" onClick={closeAndFocus}><Icon name="close" /></button></div>
      {matching.length > 0 && <div className="search-result-group" role="group" aria-label="Workspace pages"><p className="supporting">Pages</p>{matching.map(page => <button key={page.section} type="button" className="search-result" disabled={disabled} onClick={() => { if (disabled) return; close(); onPage(page.section); }}><Icon name="workspace" /><span>{page.label}</span><Icon name="arrow" /></button>)}</div>}
      {term.length < 2 ? <p className="search-guidance supporting">{renderRecords ? "Type at least 2 characters to find recent reports and runs in this team." : "Choose a team to search its reports and runs."}</p> : renderRecords ? open && <SearchRecords render={renderRecords} query={term} onDone={close} /> : !matching.length && <p className="search-guidance" role="status">No matching workspace pages.</p>}
    </div>
  </div>;
}

function SearchRecords({ render, query, onDone }: { render: SearchRecordsRenderer; query: string; onDone: () => void }) {
  return render(query, onDone);
}

class SearchBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <SearchUnavailable /> : this.props.children; }
}

function SearchUnavailable() {
  return <p className="search-guidance" role="alert">Team search is unavailable. Previous results are hidden. Reload the workspace to check your access and connection.</p>;
}

export function ConnectedSearchResults(props: { membership: VisibleMembership; query: string; onDone: () => void }) {
  return <SearchBoundary key={`${props.membership.team._id}:${props.membership.role}`}><SearchQueries {...props} /></SearchBoundary>;
}

function useSearchHistory(membership: VisibleMembership, status: RunState) {
  return useQuery_experimental({ query: api.runs.history, args: { teamId: membership.team._id, status }, throwOnError: false });
}

function SearchQueries({ membership, query, onDone }: { membership: VisibleMembership; query: string; onDone: () => void }) {
  const navigation = useRecordNavigation();
  const reports = useQuery_experimental({ query: api.reports.list, args: { teamId: membership.team._id }, throwOnError: false });
  const completed = useSearchHistory(membership, "completed");
  const failed = useSearchHistory(membership, "failed");
  const running = useSearchHistory(membership, "running");
  const queued = useSearchHistory(membership, "queued");
  const awaiting = useSearchHistory(membership, "awaiting_approval");
  const cancelled = useSearchHistory(membership, "cancelled");
  const histories = [{ status: "completed", result: completed }, { status: "failed", result: failed }, { status: "running", result: running }, { status: "queued", result: queued }, { status: "awaiting_approval", result: awaiting }, { status: "cancelled", result: cancelled }] as const;
  if (reports.status === "error" || histories.some(({ result }) => result.status === "error")) return <SearchUnavailable />;
  if (reports.status !== "success" || histories.some(({ result }) => result.status !== "success")) return <p className="search-guidance supporting" role="status">Loading recent team records…</p>;
  const windows = histories.flatMap(({ status, result }) => result.status === "success" ? [{ status, data: result.data }] : []);
  if (reports.data.some(report => report.teamId !== membership.team._id) || windows.some(window => !validRunHistory(window.data, membership.team._id, window.status))) return <SearchUnavailable />;
  const data = windows.map(window => window.data);
  const includes = (...values: (string | null)[]) => values.some(value => value?.toLocaleLowerCase().includes(query));
  const matchingReports = reports.data.filter(report => includes(report.title, report._id));
  const matchingRuns = [...new Map(data.flatMap(history => history.entries).map(run => [run.runId, run])).values()].filter(run => includes(run.reportTitle, run.targetName, run.runId, runStateLabels[run.status])).sort((a, b) => b.requestedAt - a.requestedAt || a.runId.localeCompare(b.runId));
  return <>
    {matchingReports.length > 0 && <div className="search-result-group" role="group" aria-label="Matching reports"><p className="supporting">Reports</p>{matchingReports.slice(0, 5).map(report => <button key={report._id} type="button" className="search-result" disabled={navigation?.locked} onClick={() => { if (!navigation || navigation.locked) return; onDone(); navigation.openReport(report._id); }}><Icon name="report" /><span><strong title={report.title}>{report.title}</strong><small>Open report</small></span><Icon name="arrow" /></button>)}</div>}
    {matchingRuns.length > 0 && <div className="search-result-group" role="group" aria-label="Matching runs"><p className="supporting">Runs</p>{matchingRuns.slice(0, 5).map(run => <button key={run.runId} type="button" className="search-result" disabled={navigation?.locked} onClick={() => { if (!navigation || navigation.locked) return; onDone(); navigation.openRun(run.runId); }}><Icon name="history" /><span><strong title={run.reportTitle ?? undefined}>{run.reportTitle ?? "Report unavailable"}</strong><small>{runStateLabels[run.status]}{run.targetName ? ` · ${run.targetName}` : ""}</small></span><Icon name="arrow" /></button>)}</div>}
    {!matchingReports.length && !matchingRuns.length && <p className="search-guidance" role="status">No matching recent team records.</p>}
    <p className="search-guidance supporting">Searching the newest 100 reports and up to 50 runs per status in this team. Showing up to 5 matches of each kind. Older records may be missing.</p>
  </>;
}
