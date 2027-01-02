"use client";

import { useState } from "react";
import { useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { BillingHistory, ExpensesSummary } from "./billing";
import { useRecordNavigation } from "./record-navigation";
import type { ReadState, SpendingData, SpendingHistoryData, VisibleMembership } from "./types";

export function useTeamSpending(membership: VisibleMembership): ReadState<SpendingData> {
  const query = useQuery_experimental({ query: api.runs.spending, args: { teamId: membership.team._id }, throwOnError: false });
  return query.status === "success" ? { kind: "ready", data: query.data } : { kind: query.status === "error" ? "error" : "loading" };
}

export function ConnectedBilling({ membership }: { membership: VisibleMembership }) {
  const teamId = membership.team._id;
  const navigation = useRecordNavigation();
  const spending = useTeamSpending(membership);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const query = useQuery_experimental({ query: api.runs.spendingHistory, args: { teamId, cursor }, throwOnError: false });
  const history: ReadState<SpendingHistoryData> = query.status === "success" ? { kind: "ready", data: query.data } : { kind: query.status === "error" ? "error" : "loading" };
  return <div className="billing-settings">
    <ExpensesSummary teamId={teamId} spending={spending} />
    <BillingHistory teamId={teamId} history={history} previousAvailable={cursors.length > 1} locked={navigation?.locked ?? true} onOpenRun={id => navigation?.openRun(id)}
      onPrevious={() => setCursors(previous => previous.length > 1 ? previous.slice(0, -1) : previous)}
      onOlder={() => { if (query.status === "success" && query.data.teamId === teamId && !query.data.isDone) setCursors(previous => [...previous, query.data.continueCursor]); }} />
  </div>;
}
