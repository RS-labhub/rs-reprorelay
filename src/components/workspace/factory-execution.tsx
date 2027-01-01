"use client";

import { useEffect, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { TextPanel } from "@/components/ui/text-panel";
import { DISPATCH_STALE_MS, executionStageLabels } from "@/lib/domain/dispatch";
import { MIN_WORKER_LIFETIME_MS } from "@/lib/domain/worker";
import type { RecordNavigation } from "./record-navigation";
import { RecordedTime } from "./run-history";

export type FactoryExecutionData = FunctionReturnType<typeof api.dispatch.overview>;

export function FactoryExecution({ data, navigation }: { data?: FactoryExecutionData | null; navigation: RecordNavigation }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  return <TextPanel id="factory-execution-heading" title="Execution and worker availability" description="Explicitly started dispatchers automatically claim independently approved plans within their allowance. Heartbeats report presence, not a guarantee that a browser can start.">
    {data === undefined ? <p role="status">Loading worker registrations and recorded outcomes...</p> : data === null ? <p role="alert">Worker availability is unavailable. Check the connection and installed backend before enabling dispatch. Previous execution records are hidden.</p> : <>
      {!data.workers.length ? <p>No worker registrations in the newest-20 window. An operator must start and pair a bounded dispatcher before automatic execution is available.</p> : <ul className="settings-list" aria-label="Execution workers">{data.workers.map(worker => {
        const expired = now !== null && worker.expiresAt <= now;
        const stale = now === null || now - worker.lastSeenAt >= DISPATCH_STALE_MS || worker.lastSeenAt > now;
        const ending = now !== null && worker.expiresAt - now < MIN_WORKER_LIFETIME_MS;
        const state = worker.state === "stopped" ? "Stopped" : worker.state === "unavailable" ? "Access unavailable" : now === null ? "Checking heartbeat age" : expired ? "Access expired" : stale ? "Heartbeat stale, presence unconfirmed" : worker.activeRunId ? "Run in progress" : ending || worker.claims >= worker.maxRuns ? "Allowance ending, no new claims" : "Waiting for approved work";
        return <li className="settings-row" key={worker.workerId}><div className="settings-row-content"><h3>{state}</h3><p>{worker.claims} of {worker.maxRuns} session claims consumed.</p><p className="supporting">Last heartbeat: <RecordedTime value={worker.lastSeenAt} />. Access ends: <RecordedTime value={worker.expiresAt} />.</p>{worker.progress && worker.activeRunId && <p>Last recorded stage: {executionStageLabels[worker.progress.stage]} at <RecordedTime value={worker.progress.at} />.</p>}{worker.activeRunId && <p className="supporting">An unavailable worker does not release its active run or confirm browser cleanup. Inspect the run before any new attempt.</p>}</div>{worker.activeRunId && <button type="button" className="button button-secondary" disabled={navigation.locked} onClick={() => navigation.openRun(worker.activeRunId!)}>Inspect active run</button>}</li>;
      })}</ul>}
      {data.hasMoreWorkers && <p className="supporting">Older worker registrations are omitted.</p>}
      <h3>Recorded outcomes</h3>
      <p className="supporting">Five newest requests with a terminal outcome, drawn from the newest six completed and six failed requests. Completed runs may contain assertion mismatches.</p>
      {!data.outcomes.length ? <p>No terminal outcomes in this window.</p> : <ul className="settings-list" aria-label="Factory recorded outcomes">{data.outcomes.map(run => <li className="settings-row" key={run.runId}><div className="settings-row-content"><h4>{run.status === "completed" ? "Completed, inspect assertions" : run.failureCode === "cleanup_failed" ? "Cleanup failed" : run.failureCode === "lease_expired" ? "Lease expiry recorded" : "Execution failed"}</h4><p className="supporting">Recorded finish: <RecordedTime value={run.completedAt} /></p></div><button type="button" className="button button-secondary" disabled={navigation.locked} onClick={() => navigation.openRun(run.runId)}>Inspect recorded run</button></li>)}</ul>}
      {data.hasMoreOutcomes && <p className="supporting">Additional outcomes are omitted. Open Runs for its bounded history.</p>}
    </>}
  </TextPanel>;
}
