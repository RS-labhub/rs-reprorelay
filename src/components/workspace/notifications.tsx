"use client";

import { Component, useId, type ReactNode } from "react";
import { useMutation, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Icon } from "@/components/ui/icon";
import { observationLabels } from "@/lib/domain/run-inspection";
import { notificationProblem, type NotificationProblem } from "@/lib/ui/notification-problem";
import { useRecordNavigation } from "./record-navigation";
import { SettingsFeedback, useSettingsAction } from "./settings-feedback";
import { useToolbarPopover } from "./toolbar-popover";
import type { ReadState, NotificationData, VisibleMembership } from "./types";

class NotificationsBoundary extends Component<{ children: ReactNode; teamId: VisibleMembership["team"]["_id"] }, { failed: boolean; problem?: NotificationProblem }> {
  state: { failed: boolean; problem?: NotificationProblem } = { failed: false };
  static getDerivedStateFromError(error: unknown) { return { failed: true, problem: notificationProblem(error) }; }
  render() { return this.state.failed ? <NotificationsPanel teamId={this.props.teamId} state={{ kind: "error" }} problem={this.state.problem} onSetRead={() => {}} /> : this.props.children; }
}

export function ConnectedNotifications(props: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  return <NotificationsBoundary key={`${props.membership.team._id}:${props.membership.role}`} teamId={props.membership.team._id}><NotificationQueries {...props} /></NotificationsBoundary>;
}

function NotificationQueries({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  const inbox = useQuery_experimental({ query: api.notifications.list, args: { teamId: membership.team._id }, throwOnError: false });
  const setRead = useMutation(api.notifications.setRead);
  const action = useSettingsAction(onNavigationLockChange, "Notifications");
  const navigation = useRecordNavigation();
  return <NotificationsPanel teamId={membership.team._id} state={action.problem?.denied ? { kind: "error" } : inbox.status === "success" ? { kind: "ready", data: inbox.data } : { kind: inbox.status === "error" ? "error" : "loading" }} problem={action.problem?.denied ? "denied" : inbox.status === "error" ? notificationProblem(inbox.error) : undefined} disabled={action.disabled || navigation?.locked} feedback={<SettingsFeedback action={action} />} onOpenRun={navigation?.openRun} onSetRead={item => { void action.perform(() => setRead({ teamId: membership.team._id, notificationId: item.id, read: !item.read }), item.read ? "Marked unread." : "Marked read."); }} />;
}

type Entry = NotificationData["entries"][number];

export function NotificationsPanel({ teamId, state, problem, disabled, feedback, onSetRead, onOpenRun }: {
  teamId: VisibleMembership["team"]["_id"];
  state: ReadState<NotificationData>;
  problem?: NotificationProblem;
  disabled?: boolean;
  feedback?: ReactNode;
  onSetRead: (item: Entry) => void;
  onOpenRun?: (runId: Entry["runId"]) => void;
}) {
  const { anchor, panel, open, position, onToggle } = useToolbarPopover(440, "end");
  const panelId = useId();
  const statusId = useId();
  const data = state.kind === "ready" && state.data.teamId === teamId ? state.data : undefined;
  const unavailable = state.kind === "error" || state.kind === "ready" && !data;
  const failure = problem ?? (state.kind === "ready" && !data ? "denied" : "unavailable");
  const unread = data?.entries.filter(item => !item.read).length;
  return <section className="notifications" aria-label="Your notifications">
    <div className="notification-toolbar" ref={anchor}>
      <button type="button" className="toolbar-icon-button notification-bell" aria-label="Notifications" title="Notifications" aria-expanded={open} aria-controls={panelId} aria-describedby={statusId} popoverTarget={panelId} onClick={position}><Icon name="bell" width={20} height={20} />{Boolean(unread) && <span className="notification-badge" aria-hidden="true">{unread}</span>}{unavailable && <span className="notification-unavailable-dot" aria-hidden="true" />}</button>
    </div>
    <div ref={panel} id={panelId} popover="auto" onToggle={onToggle} className="toolbar-popover notification-content">
      <div className="notification-heading"><h2>Your issue notifications</h2><button type="button" className="toolbar-icon-button" aria-label="Close notifications" popoverTarget={panelId} popoverTargetAction="hide"><Icon name="close" /></button></div>
      <p id={statusId} className="supporting" role="status">{unavailable ? failure === "not_installed" ? "Notification setup required" : "Notifications unavailable" : unread !== undefined ? `${unread} unread in latest 50` : "Loading notifications…"}</p>
      {feedback}
      {!unavailable && <p className="supporting">Private to you in this team. New issues notify the report author, requester and approving teammate once per person.</p>}
      {unavailable ? <p role="alert" className="notice">{failure === "not_installed" ? "Notifications are not set up yet. Ask your workspace operator to finish setup. Reloading will not complete setup." : failure === "denied" ? "Notifications are hidden because your access could not be confirmed. Reload the workspace or sign in again to check your membership." : "Notifications could not be loaded. Previous notifications are hidden. Reload the workspace to try again."}</p> : !data ? <p role="status" aria-busy="true">Loading your notifications…</p> : <>
        <p className="supporting">Showing up to 50 newest notifications. Counts apply to the items shown.{data.hasMore ? " Older notifications are outside this window and may be unread." : ""}{data.omitted ? " Some entries are unavailable and have been hidden." : ""} Opening an issue does not change its read state.</p>
        {!data.entries.length ? <p>{data.hasMore || data.omitted ? "No accessible notifications in this window." : "No issue notifications yet. New recorded issues involving you will appear here."}</p> : <ul className="notification-list" aria-label="Issue notifications">{data.entries.map(item => <li key={item.id} className="notification-row">
          <div className="notification-summary"><div className="notification-state"><span className={item.read ? "supporting" : "notification-unread"}>{item.read ? "Read" : "Unread"}</span><span>{observationLabels[item.kind]}</span></div><h3 title={item.reportTitle}>{item.reportTitle}</h3><p className="supporting">{item.targetName} · <time dateTime={new Date(item.recordedAt).toISOString()}>{new Date(item.recordedAt).toLocaleString()}</time></p></div>
          <div className="notification-actions"><a className="button button-secondary" role={disabled ? "link" : undefined} href={disabled ? undefined : `/app?team=${encodeURIComponent(teamId)}&tab=runs&run=${encodeURIComponent(item.runId)}`} aria-disabled={disabled || undefined} aria-label={`Inspect run for ${item.reportTitle}`} onClick={event => { if (disabled || onOpenRun) { event.preventDefault(); if (!disabled) { panel.current?.hidePopover(); onOpenRun?.(item.runId); } } }}>Inspect run<Icon name="arrow" /></a><button type="button" className="button button-secondary" disabled={disabled} aria-label={`Mark ${item.reportTitle} ${item.read ? "unread" : "read"}`} onClick={() => onSetRead(item)}>Mark {item.read ? "unread" : "read"}</button></div>
        </li>)}</ul>}
      </>}
    </div>
  </section>;
}
