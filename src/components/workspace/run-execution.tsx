"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery_experimental } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { ExecutionAvailability } from "@/lib/domain/execution-availability";
import { executionScopeSchema } from "@/lib/domain/execution-availability";
import { readExecutionAvailability } from "@/lib/ui/execution-availability";
import type { RunInspectionData, VisibleMembership } from "./types";

type Readiness = FunctionReturnType<typeof api.runs.execution>;
const blocked: Record<NonNullable<Readiness["block"]>, string> = {
  role: "Your current membership can inspect this run. A developer, admin or owner must perform the operator handoff.",
  approval_required: "A different admin or owner must approve the exact plan first.",
  not_queued: "This request is no longer waiting for a worker. Inspect its current recorded status.",
  invalid_context: "The report, approved target or saved plan could not be confirmed. Ask an admin or owner to review this request.",
  target_disabled: "The approved target is disabled. Ask an admin or owner to review its authorization.",
  approval_stale: "The independent approval is missing or outside the thirty-minute claim window. Ask an admin or owner to review a new request.",
  approver_unavailable: "The independent approver no longer has current approval authority. Ask an admin or owner to review a new request.",
  team_busy: "Another run still owns this team's execution slot. An elapsed lease needs explicit reconciliation before another attempt.",
  claim_limit: "The team's five-claim limit for the last twenty-four hours has been reached. Failed and expired runs still count.",
  budget_unavailable: "The team's spending balance or reviewed execution cost is unavailable. Ask the operator to reconcile the balance and confirm current pricing before execution.",
  budget_exhausted: "The next run exceeds the team's shared lifetime $5 USD allowance. Failed and expired runs still count. This allowance does not reset.",
};

export function ConnectedRunExecution({ membership, run, disabled = false }: { membership: VisibleMembership; run: RunInspectionData["run"]; disabled?: boolean }) {
  const [checkedAt, setCheckedAt] = useState(Date.now);
  useEffect(() => {
    if (run.status !== "queued") return;
    const timer = window.setInterval(() => setCheckedAt(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [run.status]);
  const query = useQuery_experimental({ query: api.runs.execution, args: run.status === "queued" ? { teamId: membership.team._id, runId: run.runId, checkedAt } : "skip", throwOnError: false });
  if (run.status !== "queued") return null;
  const ready = query.status === "success" && query.data.teamId === membership.team._id && query.data.runId === run.runId && query.data.status === run.status && query.data.checkedAt === checkedAt;
  return <section className="report-subsection" aria-labelledby="run-execution-heading">
    <h3 id="run-execution-heading">Execution handoff</h3>
    {query.status === "pending" ? <p role="status" aria-busy="true">Checking this request&apos;s execution requirements...</p> : !ready ? <p role="status">Execution unavailable. Current access and execution requirements could not be confirmed. Check your connection and reload; no worker was started.</p> : query.data.block ? <><p role="status">Execution unavailable</p><p className="supporting">{blocked[query.data.block]}</p></> : !query.data.canExecute ? <p role="status">Execution unavailable. Current execution permission could not be confirmed.</p> : <OperatorHandoff key={`${run.runId}:${membership.role}:${query.data.block}`} teamId={membership.team._id} runId={run.runId} recordVideo={run.recordVideo} disabled={disabled} />}
    <p className="supporting">Approval leaves this request queued. Recording, saving, pairing and opening this page do not record a run claim. A confirmed run claim changes the stored status to Running; browser-step progress is not recorded.</p>
  </section>;
}

function OperatorHandoff({ teamId, runId, recordVideo, disabled }: { teamId: string; runId: string; recordVideo?: true; disabled: boolean }) {
  const [availability, setAvailability] = useState<ExecutionAvailability>();
  const [state, setState] = useState<"idle" | "loading" | "failed" | "ready">("idle");
  const active = useRef(false); const inflight = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  async function check() {
    if (disabled || inflight.current) return;
    inflight.current = true; setAvailability(undefined); setState("loading");
    try {
      const result = await readExecutionAvailability({ teamId, runId });
      if (active.current) { setAvailability(result); setState("ready"); }
    } catch { if (active.current) setState("failed"); }
    finally { if (active.current) inflight.current = false; }
  }
  return <>
    <p role="status">{state === "loading" ? "Checking the local execution gate..." : state === "failed" || availability?.gate === "disabled" ? "Execution unavailable" : "Waiting for an operator"}</p>
    <p className="supporting">{state === "failed" ? "The local broker may be disabled, unavailable or unable to confirm access. Check the operator setup and your sign-in before checking again." : availability?.gate === "disabled" ? "The local server reported that browser execution is disabled. Pairing cannot enable it." : availability?.gate === "enabled" ? "The local server reported an enabled execution gate. Worker presence is unconfirmed, and this check does not reserve or start a worker." : "No worker availability has been confirmed. An operator must separately authorize execution and spending, start the single-run CLI and pair it with this team."}</p>
    <button type="button" className="button button-secondary" disabled={disabled} aria-disabled={state === "loading" || undefined} aria-busy={state === "loading" || undefined} onClick={() => void check()}>Check execution availability</button>
    {executionScopeSchema.safeParse({ teamId, runId }).success && <details className="report-subsection"><summary>Operator handoff instructions</summary>
      <p>After separate execution and spending approval, use the local operator procedure for this exact run:</p>
      {recordVideo && <p className="supporting">This request includes private replay video. The operator must separately enable replay recording on both the server and CLI, verify the video storage policy and confirm the local recorder is available. Ordinary workers skip video requests.</p>}
      <p><code className="wrap-identifier">bun run factory:once --execute --run-id {runId}{recordVideo ? " --record-video" : ""}</code></p>
      <p className="supporting">The command requires the existing local broker and paid-browser opt-ins. Compare the CLI phrase, explicitly choose this team, and confirm the exact run ID during pairing. The worker must recheck membership, current approval, target, lease slot and spending limits before a claim.</p>
      <p className="supporting">An unavailable or changed run never falls back to another request. For an uncertain claim or result, inspect this exact run and remote-browser cleanup before any new attempt. Vendor recording remains disabled.</p>
    </details>}
  </>;
}
