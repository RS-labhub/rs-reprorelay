"use client";

import { TextPanel } from "@/components/ui/text-panel";
import { Icon } from "@/components/ui/icon";
import { TEAM_LIFETIME_BUDGET_MICROS, validReservedSpending } from "@/lib/domain/spending";
import type { Id } from "../../../convex/_generated/dataModel";
import type { ReadState, SpendingData, SpendingHistoryData } from "./types";

function money(micros: number): string {
  return `${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(micros / 1_000_000)} USD`;
}

function validBalance(data: SpendingData, teamId: Id<"teams">): boolean {
  return data.teamId === teamId && data.currency === "USD" && data.limitMicros === TEAM_LIFETIME_BUDGET_MICROS &&
    (data.reservedMicros === null && data.remainingMicros === null || validReservedSpending(data.reservedMicros) && data.remainingMicros === data.limitMicros - data.reservedMicros);
}

export function ExpensesSummary({ teamId, spending, onOpenBilling, locked = false }: { teamId: Id<"teams">; spending: ReadState<SpendingData>; onOpenBilling?: () => void; locked?: boolean }) {
  const data = spending.kind === "ready" && validBalance(spending.data, teamId) ? spending.data : undefined;
  return <TextPanel id="current-expenses-heading" title="Current expenses" description="Reserved run costs for this team, in USD.">
    {spending.kind === "loading" ? <p role="status" aria-busy="true" className="supporting">Loading team expenses…</p> : !data ? <div role="alert"><p>Team expenses are unavailable. Check your connection and sign-in, then reopen Billing.</p></div> : <>
      <dl className="billing-balances">
        <div><dt>Reserved run costs</dt><dd>{data.reservedMicros === null ? "Unavailable" : money(data.reservedMicros)}</dd></div>
        <div><dt>Remaining allowance</dt><dd>{data.remainingMicros === null ? "Unavailable" : money(data.remainingMicros)}</dd></div>
        <div><dt>Lifetime allowance</dt><dd>{money(data.limitMicros)}</dd></div>
      </dl>
      {data.reservedMicros === null ? <p role="status" className="supporting">This team’s balance needs reconciliation. An unknown balance does not mean zero expenses.</p> : data.remainingMicros === 0 ? <p role="status" className="supporting">The lifetime allowance is fully reserved. Additional runs are blocked.</p> : data.reservedMicros === 0 ? <p className="supporting">No run costs reserved yet.</p> : null}
      <p className="supporting">Reservations are spending limits set aside for claimed runs, not invoiced charges. The allowance does not reset.</p>
    </>}
    {onOpenBilling && <div className="form-actions"><button type="button" className="button button-secondary" disabled={locked} onClick={() => { if (!locked) onOpenBilling(); }}>View billing in Settings<Icon name="arrow" /></button></div>}
  </TextPanel>;
}

const statuses = { awaiting_approval: "Awaiting approval", queued: "Queued", running: "Running", completed: "Completed", failed: "Failed", cancelled: "Cancelled" };

export function BillingHistory({ teamId, history, previousAvailable, onPrevious, onOlder, onOpenRun, locked = false }: {
  teamId: Id<"teams">; history: ReadState<SpendingHistoryData>; previousAvailable: boolean; onPrevious: () => void; onOlder: () => void; onOpenRun: (runId: Id<"runs">) => void; locked?: boolean;
}) {
  const data = history.kind === "ready" && history.data.teamId === teamId && history.data.page.every(row => row.teamId === teamId) ? history.data : undefined;
  return <TextPanel id="billing-history-heading" title="Run cost history" description="Browse all recorded reservations, newest run requests first. Each page checks up to 25 requests.">
    <p className="supporting">Costs are reserved when a worker claims a run. Failed and expired runs still count toward the lifetime allowance. Actual provider charges and invoices are not recorded here.</p>
    {history.kind === "loading" ? <p role="status" aria-busy="true" className="supporting">Loading cost history…</p> : !data ? <div role="alert"><p>Cost history is unavailable. Reopen Billing to try again. If the problem continues, ask the operator to confirm the billing update is installed.</p></div> : <>
      {data.page.length ? <ul className="settings-list" aria-label="Run cost reservations">{data.page.map(row => <li className="settings-row" key={row.runId}>
        <div className="settings-row-content"><h3>{row.reportTitle ?? "Report unavailable"}</h3><p className="supporting">{row.targetName ?? "Target unavailable"} · {statuses[row.status]}</p><p className="supporting">Reserved {row.reservedAt === null ? "at an unavailable time" : <time dateTime={new Date(row.reservedAt).toISOString()}>{new Date(row.reservedAt).toLocaleString()}</time>}</p><code>{row.runId}</code></div>
        <div className="billing-reservation"><strong>{row.amountMicros === null ? "Amount unavailable" : money(row.amountMicros)}</strong><button type="button" className="button button-secondary" disabled={locked} aria-label={`Inspect cost for run ${row.runId}`} onClick={() => { if (!locked) onOpenRun(row.runId); }}>Inspect run<Icon name="arrow" /></button></div>
      </li>)}</ul> : <p className="settings-empty">{!previousAvailable && data.isDone ? "No run cost reservations recorded." : "No reservations in this page of requests."}</p>}
      <p className="supporting">{data.isDone ? "End of recorded history." : "Older requests remain. Continue to see the full history."} Page amounts may differ from the team balance if earlier spending needs reconciliation.</p>
    </>}
    <div className="form-actions"><button type="button" className="button button-secondary" disabled={locked || !previousAvailable} onClick={() => { if (!locked && previousAvailable) onPrevious(); }}>Previous page</button><button type="button" className="button button-secondary" disabled={locked || !data || data.isDone} onClick={() => { if (!locked && data && !data.isDone) onOlder(); }}>Older requests<Icon name="arrow" /></button></div>
  </TextPanel>;
}
