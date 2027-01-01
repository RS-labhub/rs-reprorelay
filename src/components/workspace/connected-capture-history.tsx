"use client";

import { Component, type ReactNode } from "react";
import { useMutation, useQuery_experimental, useConvexConnectionState } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { CaptureHistory, CaptureHistoryUnavailable } from "./capture-history";
import type { ReportActionState } from "./reports-section";
import type { VisibleMembership } from "./types";

type Props = { membership: VisibleMembership; reportId: Id<"reports">; action: ReportActionState };
class HistoryBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <CaptureHistoryUnavailable /> : this.props.children; }
}

export function ConnectedCaptureHistory(props: Props) {
  return <HistoryBoundary key={`${props.membership.team._id}:${props.membership.role}:${props.reportId}`}><HistoryData {...props} /></HistoryBoundary>;
}

function HistoryData({ membership, reportId, action }: Props) {
  const teamId = membership.team._id;
  const result = useQuery_experimental({ query: api.captures.history, args: { teamId, reportId }, throwOnError: false });
  const connection = useConvexConnectionState();
  const read = useMutation(api.captures.read);
  const share = useMutation(api.captures.reviewAndShare);
  const remove = useMutation(api.captures.remove);
  const request = useMutation(api.runs.request);
  return <CaptureHistory membership={membership} reportId={reportId} action={action} state={!connection.isWebSocketConnected || result.status === "error" ? { kind: "error" } : result.status !== "success" ? { kind: "loading" } : { kind: "ready", data: result.data }} actions={{
    read: captureId => read({ teamId, reportId, captureId }),
    share: (captureId, reviewedPlan) => share({ teamId, reportId, captureId, reviewedPlan, reviewedForSensitiveData: true, shareWithTeam: true }),
    remove: captureId => remove({ teamId, captureId, reviewedDeletion: true }),
    request: (captureId, plan) => request({ reportId, captureId, path: plan.path, actions: plan.actions }),
  }} />;
}
