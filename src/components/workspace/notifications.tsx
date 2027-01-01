"use client";

import { Component, useId, useState, type ReactNode } from "react";
import { useMutation, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Icon } from "@/components/ui/icon";
import { observationLabels } from "@/lib/domain/run-inspection";
import { useRecordNavigation } from "./record-navigation";
import { SettingsFeedback, useSettingsAction } from "./settings-feedback";
import type { ReadState, NotificationData, VisibleMembership } from "./types";

class NotificationsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert" className="notice">Notifications are unavailable. Reload the workspace to check again.</p> : this.props.children; }
}

export function ConnectedNotifications(props: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  return <NotificationsBoundary key={`${props.membership.team._id}:${props.membership.role}`}><NotificationQueries {...props} /></NotificationsBoundary>;
}

function NotificationQueries({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange: (locked: boolean) => void }) {
  const inbox = useQuery_experimental({ query: api.notifications.list, args: { teamId: membership.team._id }, throwOnError: false });
  const setRead = useMutation(api.notifications.setRead);
  const action = useSettingsAction(onNavigationLockChange, "Notifications");
  const navigation = useRecordNavigation();
  return <NotificationsPanel teamId={membership.team._id} state={action.problem?.denied ? { kind: "error" } : inbox.status === "success" ? { kind: "ready", data: inbox.data } : { kind: inbox.status === "error" ? "error" : "loading" }} disabled={action.disabled || navigation?.locked} feedback={<SettingsFeedback action={action} />} onOpenRun={navigation?.openRun} onSetRead={item => { void action.perform(() => setRead({ teamId: membership.team._id, notificationId: item.id, read: !item.read }), item.read ? "Marked unread." : "Marked read."); }} />;
}

type Entry = NotificationData["entries"][number];

export function NotificationsPanel({ teamId, state, disabled, feedback, onSetRead, onOpenRun }: {
  teamId: VisibleMembership["team"]["_id"];
  state: ReadState<NotificationData>;
  disabled?: boolean;
  feedback?: ReactNode;
  onSetRead: (item: Entry) => void;
  onOpenRun?: (runId: Entry["runId"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const data = state.kind === "ready" && state.data.teamId === teamId ? state.data : undefined;
  const unavailable = state.kind === "error" || state.kind === "ready" && !data;
  const unread = data?.entries.filter(item => !item.read).length;
  return <section className="notifications" aria-label="Your notifications">
    <div className="notification-toolbar">
      <button type="button" className="button button-secondary" aria-expanded={open} aria-controls={panelId} disabled={disabled} onClick={() => setOpen(value => !value)}><Icon name="history" />Notifications</button>
      <p className="supporting" role="status">{unavailable ? "Notifications unavailable" : unread !== undefined ? `${unread} unread in latest 50` : "Loading notifications…"}</p>
    </div>
    {feedback}
    <div id={panelId} hidden={!open} className="notification-content">
      <h2>Your issue notifications</h2>
      <p className="supporting">Private to you in this team. New issues notify the report author, requester and approving teammate once per person.</p>
      {unavailable ? <p role="alert" className="notice">Notifications are hidden because access or the connection could not be confirmed. Reload the workspace to check again.</p> : !data ? <p role="status" aria-busy="true">Loading your notifications…</p> : <>
        <p className="supporting">Showing up to 50 newest notifications. Counts apply to the items shown.{data.hasMore ? " Older notifications are outside this window and may be unread." : ""}{data.omitted ? " Some entries are unavailable and have been hidden." : ""} Opening an issue does not change its read state.</p>
        {!data.entries.length ? <p>{data.hasMore || data.omitted ? "No accessible notifications in this window." : "No issue notifications yet. New recorded issues involving you will appear here."}</p> : <ul className="notification-list" aria-label="Issue notifications">{data.entries.map(item => <li key={item.id} className="notification-row">
          <div className="notification-summary"><div className="notification-state"><span className={item.read ? "supporting" : "notification-unread"}>{item.read ? "Read" : "Unread"}</span><span>{observationLabels[item.kind]}</span></div><h3>{item.reportTitle}</h3><p className="supporting">{item.targetName} · <time dateTime={new Date(item.recordedAt).toISOString()}>{new Date(item.recordedAt).toLocaleString()}</time></p></div>
          <div className="notification-actions"><a className="button button-secondary" role={disabled ? "link" : undefined} href={disabled ? undefined : `/app?team=${encodeURIComponent(teamId)}&tab=runs&run=${encodeURIComponent(item.runId)}`} aria-disabled={disabled || undefined} aria-label={`Inspect run for ${item.reportTitle}`} onClick={event => { if (disabled || onOpenRun) { event.preventDefault(); if (!disabled) onOpenRun?.(item.runId); } }}>Inspect run<Icon name="arrow" /></a><button type="button" className="button button-secondary" disabled={disabled} aria-label={`Mark ${item.reportTitle} ${item.read ? "unread" : "read"}`} onClick={() => onSetRead(item)}>Mark {item.read ? "unread" : "read"}</button></div>
        </li>)}</ul>}
      </>}
    </div>
  </section>;
}
