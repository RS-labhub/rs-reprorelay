"use client";

import { needsAttention, observationLabels, runStateLabels, type RunHistoryFilter } from "@/lib/domain/run-inspection";
import type { ReadState, RunHistoryData, VisibleMembership } from "./types";
import { TextPanel } from "@/components/ui/text-panel";

export function RecordedTime({ value }: { value: number | null }) {
  if (value === null || !Number.isFinite(value) || value < 0 || value > 8_640_000_000_000_000) return <>Not recorded</>;
  const date = new Date(value);
  return <time dateTime={date.toISOString()} title={date.toISOString()}>{date.toLocaleString()}</time>;
}

export function validRunHistory(data: RunHistoryData, teamId: string, filter: RunHistoryFilter): boolean {
  return data.teamId === teamId && data.status === filter && data.entries.every(entry => entry.teamId === teamId && (filter === "needs_attention" ? needsAttention(entry.status, entry.observationKind) : entry.status === filter));
}

export function RunHistoryList({ data, onSelect, disabled = false, limit = 50, compact = false }: { data: RunHistoryData; onSelect: (id: RunHistoryData["entries"][number]["runId"]) => void; disabled?: boolean; limit?: number; compact?: boolean }) {
  const attention = data.status === "needs_attention";
  const statusLabel = data.status === "needs_attention" ? "Needs attention" : runStateLabels[data.status];
  const entries = data.entries.slice(0, limit);
  const windowDescription = attention ? `Showing ${entries.length} recorded ${entries.length === 1 ? "issue" : "issues"} from the newest 50 completed and 50 failed requests, newest requests first. This is a limited history window, not the team’s total. Unavailable observations are excluded and do not count as passed.` : `${entries.length} ${statusLabel.toLowerCase()} ${entries.length === 1 ? "run" : "runs"} shown, newest requests first. Recent runs only; this is not the team's total.`;
  return <>
    {compact ? <details className="overview-history-window supporting"><summary>{entries.length} recorded {entries.length === 1 ? "issue" : "issues"} in this limited window</summary><p>{windowDescription}</p></details> : <p className="supporting queue-window">{windowDescription}</p>}
    {data.hasMore && <p role="status" className="supporting queue-window">{attention ? "More requests or issues exist beyond this view. Older issues may be missing, even when no issues are shown. Reloading does not expand this window." : "Only the newest 50 requests with this status are shown. Older requests are not available in this list, and reloading will not show more."}</p>}
    {data.entries.length > entries.length && <p className="supporting queue-window">Overview shows up to five issues. Open Runs and choose Needs attention to see up to 50 from the same window.</p>}
    {compact && entries.length > 2 && <p id="overview-attention-scroll-hint" className="supporting overview-scroll-hint">Scroll this list to view the issues shown here.</p>}
    {!entries.length ? <div className="settings-empty"><h3>{attention ? "No recorded issues in this window" : "No runs in this view"}</h3><p className="supporting">{attention ? "This view includes completed assertion mismatches, execution failures, cleanup failures and recorded lease expiry. It does not establish that all runs passed. Choose Completed or Failed in Runs to inspect unavailable results." : "Choose another run status to browse its records. To request a new run, open a report in Reports and prepare a plan for a teammate to approve."}</p></div> : <ul className={`settings-list${compact ? " overview-run-list" : ""}`} tabIndex={compact ? 0 : undefined} aria-describedby={compact && entries.length > 2 ? "overview-attention-scroll-hint" : undefined} aria-label={attention ? "Runs needing attention" : "Team runs"}>{entries.map(entry => <li className="settings-row" key={entry.runId}>
      <div className="settings-row-content"><h3>{entry.reportTitle ?? "Report unavailable"}</h3><p className="supporting wrap-identifier">{entry.targetName ?? "Approved app unavailable"}{!compact && entry.targetOrigin ? ` · ${entry.targetOrigin}` : ""}</p><p className="supporting">{attention ? "Issue" : "Result"}: <span className={`run-outcome run-outcome-${entry.observationKind === "assertions_passed" ? "success" : entry.observationKind === "assertion_mismatch" || entry.observationKind === "lease_expired" ? "warning" : entry.observationKind === "execution_failed" || entry.observationKind === "cleanup_failed" ? "danger" : "neutral"}`}>{observationLabels[entry.observationKind]}</span>{!compact && <> · Status: {runStateLabels[entry.status]}</>}</p><p className="supporting">Requested <RecordedTime value={entry.requestedAt} />{attention && !compact && <> · Finished <RecordedTime value={entry.completedAt} /></>}</p><details className={compact ? "overview-run-context supporting" : undefined}><summary>{compact ? "Run details" : "Run identifier"}</summary>{compact && <><p>{entry.targetOrigin ?? "App origin unavailable"}</p><p>Status: {runStateLabels[entry.status]}</p><p>Finished <RecordedTime value={entry.completedAt} /></p></>}<code className="wrap-identifier">{entry.runId}</code></details></div>
      <button type="button" className="button button-secondary" disabled={disabled} aria-label={`Inspect run ${entry.runId}`} onClick={() => { if (!disabled) onSelect(entry.runId); }}>Inspect run</button>
    </li>)}</ul>}
  </>;
}

export function NeedsAttention({ membership, history, onSelect, disabled }: { membership: VisibleMembership; history: ReadState<RunHistoryData>; onSelect: (id: RunHistoryData["entries"][number]["runId"]) => void; disabled?: boolean }) {
  const unavailable = history.kind === "error" || history.kind === "ready" && !validRunHistory(history.data, membership.team._id, "needs_attention");
  return <TextPanel id="overview-attention-heading" title="Needs attention" description="Find recorded mismatches and replay problems, then inspect the exact run.">
    {unavailable ? <div role="alert"><p>We couldn’t load this team’s recorded issues. Previous results are hidden.</p><p className="supporting">Check your connection and sign-in, then reload the workspace.</p></div> : history.kind !== "ready" ? <p role="status" aria-busy="true">Loading recorded issues…</p> : <RunHistoryList data={history.data} onSelect={onSelect} disabled={disabled} limit={5} compact />}
  </TextPanel>;
}
