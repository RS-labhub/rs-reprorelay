"use client";

import { Icon } from "@/components/ui/icon";
import { TextPanel } from "@/components/ui/text-panel";
import { can } from "@/lib/domain/permissions";
import type { RecordNavigation } from "./record-navigation";
import type { ApprovalQueueData, FactoryDestination, TeamReports, TeamTargets, VisibleMembership } from "./types";
import { FactoryExecution, type FactoryExecutionData } from "./factory-execution";

export type FactoryData = { targets: TeamTargets; reports: TeamReports; queue: ApprovalQueueData; dispatch?: FactoryExecutionData | null };
export type FactoryProps = {
  membership: VisibleMembership;
  navigation: RecordNavigation;
  openSection: (section: FactoryDestination) => void;
  workerAvailable: boolean;
};

export function FactoryUnavailable() {
  return <TextPanel id="factory-heading" title="Factory unavailable"><div role="alert"><p>We could not load this team&apos;s workflow or confirm your access. Previous records are hidden.</p><p className="supporting">Check your connection and reload the workspace. Ask a team owner if access is still unavailable.</p></div></TextPanel>;
}

export function FactorySection({ membership, navigation, openSection, workerAvailable, data }: FactoryProps & { data?: FactoryData }) {
  const teamId = membership.team._id;
  if (data && (data.targets.some(target => target.teamId !== teamId) || data.reports.some(report => report.teamId !== teamId) || [...data.queue.awaiting, ...data.queue.queued].some(run => run.teamId !== teamId) || data.dispatch && (data.dispatch.teamId !== teamId || data.dispatch.workers.some(worker => worker.teamId !== teamId)))) return <FactoryUnavailable />;
  const writer = can(membership.role, "report:write");
  const manager = can(membership.role, "target:manage");
  const enabled = data?.targets.filter(target => target.enabled).length ?? 0;
  const locked = navigation.locked || !data;
  const go = (section: FactoryDestination) => { if (!locked) openSection(section); };
  const queued = data?.queue.queued ?? [];
  const awaiting = data?.queue.awaiting ?? [];
  const next = !data ? "Loading team workflow" : !writer ? "Review your team's work" : queued.length ? "Approved runs are waiting for a worker" : awaiting.length ? "Plans are waiting for independent approval" : !enabled ? "Start with an approved target" : "Report a bug and prepare its plan";
  return <div className="factory-workspace">
    <TextPanel id="factory-heading" title="From report to verified result" description="The factory connects your team's reports, independent reviews, bounded browser runs and evidence. Each handoff uses the existing review controls.">
      <div className="factory-next" aria-busy={!data}>
        <h3>{next}</h3>
        {!data ? <p role="status">Loading approved targets, reports and pending runs...</p> : <>
          <p className="supporting">{!writer ? "Your viewer role can inspect reports, plans and results. Ask a team owner if you need to submit or execute work." : queued.length ? "Approval has queued these plans. A separately started, paired and opted-in local worker must claim a run before a browser starts." : awaiting.length ? "A different admin or owner must review each immutable plan. Requesters cannot approve their own runs." : !enabled ? manager ? "Register an application your team owns or is authorized to test, then save a report against that target." : "Ask an admin or owner to register or enable an approved target. You can browse existing reports while you wait." : "Save the problem in Reports, add exact clicks and expected text, then request a run for another teammate to approve."}</p>
          <div className="form-actions">
            {!writer ? <button type="button" className="button button-primary" disabled={locked} onClick={() => go("runs")}>View run results<Icon name="arrow" /></button> : queued.length || awaiting.length ? <button type="button" className="button button-primary" disabled={locked} onClick={() => go("queue")}>Open approval queue<Icon name="arrow" /></button> : !enabled && manager ? <button type="button" className="button button-primary" disabled={locked} onClick={() => go("targets")}>Set up approved target<Icon name="arrow" /></button> : enabled ? <button type="button" className="button button-primary" disabled={locked} onClick={() => { if (!locked) navigation.openNewReport(); }}><Icon name="plus" />New report</button> : <button type="button" className="button button-primary" disabled={locked} onClick={() => go("reports")}>View reports</button>}
          </div>
        </>}
      </div>
    </TextPanel>
    <FactoryExecution data={data?.dispatch} navigation={navigation} />
    <TextPanel id="factory-stages-heading" title="How the factory works" description="Move through these stages for each bug. These are workflow steps, not a live progress indicator.">
      <ol className="factory-stages">
        <li className="settings-row"><div className="settings-row-content"><h3>Choose an approved target</h3><p className="supporting">Admins and owners register exact website origins that the team is authorized to test.</p>{data && <p>{enabled} enabled {enabled === 1 ? "target" : "targets"} in the current target list.</p>}</div><button type="button" className="button button-secondary" disabled={locked} onClick={() => go("targets")}>Approved targets</button></li>
        <li className="settings-row"><div className="settings-row-content"><h3>Report and plan</h3><p className="supporting">Developers and above save a report, define clicks and expected text, then explicitly request review. Record session is linked from a saved report and requires target opt-in.</p>{data && <p>{data.reports.length} {data.reports.length === 1 ? "report" : "reports"} in the newest-100 window. Older reports may be outside this view.</p>}</div><button type="button" className="button button-secondary" disabled={locked} onClick={() => go("reports")}>Open reports</button></li>
        <li className="settings-row"><div className="settings-row-content"><h3>Get independent approval</h3><p className="supporting">A different admin or owner reviews the exact immutable plan before approving it.</p>{data && <p>{awaiting.length}{data.queue.hasMoreAwaiting ? "+" : ""} awaiting approval in the oldest-50 window.</p>}</div><button type="button" className="button button-secondary" disabled={locked} onClick={() => go("queue")}>Review requests</button></li>
        <li className="settings-row"><div className="settings-row-content"><h3>Execute the approved plan</h3><p className="supporting">An operator starts a local dispatcher and pairs an explicit session allowance with developer-or-higher access. Independently approved plans are picked up automatically while that allowance remains valid. Mastra validates each plan before the bounded Anchor browser test.</p>{data && <p>{queued.length}{data.queue.hasMoreQueued ? "+" : ""} queued in the oldest-50 window. Check worker heartbeats above for reported availability.</p>}<p className="supporting">Hosted execution is not available yet. The operator must separately authorize paid execution.</p>{!workerAvailable && <p className="supporting">Worker pairing is unavailable in this workspace.</p>}</div>{writer && workerAvailable && <button type="button" className="button button-secondary" disabled={locked} onClick={() => go("worker")}>Open worker pairing</button>}</li>
        <li className="settings-row"><div className="settings-row-content"><h3>Inspect evidence and proposals</h3><p className="supporting">Open a run to compare expected assertions with recorded outcomes. A completed run can contain a mismatch. Available evidence has separate private review and sharing controls; stored patch proposals remain inert.</p></div><button type="button" className="button button-secondary" disabled={locked} onClick={() => go("runs")}>Inspect runs</button></li>
        <li className="settings-row"><div className="settings-row-content"><h3>Verify a fix</h3><p className="supporting">From an eligible original run, request verification against an approved fixed path with the same assertions. The new run needs its own independent approval. Compare recorded results in Runs.</p></div><button type="button" className="button button-secondary" disabled={locked} onClick={() => go("runs")}>Open verification in Runs</button></li>
      </ol>
      <p className="supporting settings-footnote">Current replay supports clicks and text checks using data-testid selectors on public HTTPS targets. Automatic patch generation and replay video are not available yet.</p>
    </TextPanel>
    {data && <TextPanel id="factory-pending-heading" title="Pending handoffs" description="Up to five requests from each oldest-50 queue window. These are pending plans, not completed results.">
      {awaiting.length === 0 && queued.length === 0 ? <p>No pending runs in these queue windows. Open Reports to prepare a plan, or Runs to inspect recorded results.</p> : <ul className="settings-list" aria-label="Factory pending runs">{[...awaiting.slice(0, 5), ...queued.slice(0, 5)].map(entry => <li className="settings-row" key={entry.runId}><div className="settings-row-content"><h3>{entry.report?.title ?? "Report context unavailable"}</h3><p className="supporting">{entry.status === "queued" ? "Queued, waiting for a worker claim" : "Awaiting independent approval"} · {entry.target?.name ?? "Target context unavailable"}</p><p className="supporting">{entry.approvalBlock === "self" ? "You requested this run. A different admin or owner must approve it." : entry.target && !entry.target.enabled ? "Target disabled. An admin or owner must enable it before execution." : !entry.plan ? "Plan context unavailable. Inspect the request before continuing." : "Open the exact request to inspect its plan and current permissions."}</p></div><button type="button" className="button button-secondary" disabled={locked} aria-label={`Open pending run ${entry.runId}`} onClick={() => { if (!locked) navigation.openQueue(entry.runId); }}>Open request<Icon name="arrow" /></button></li>)}</ul>}
      {(awaiting.length > 5 || queued.length > 5 || data.queue.hasMoreAwaiting || data.queue.hasMoreQueued) && <p className="supporting">Additional requests are omitted here. Open Approval queue for its bounded lists, or the original report to locate a newer request.</p>}
    </TextPanel>}
  </div>;
}
