"use client";

import { Component, type ReactNode } from "react";
import { useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { TeamOverview, type TeamOverviewProps } from "./team-overview";
import { useTeamSpending } from "./connected-billing";

type Props = Omit<TeamOverviewProps, "reports" | "targets" | "error" | "attention" | "spending">;

class OverviewBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function ConnectedTeamOverview(props: Props) {
  return <OverviewBoundary key={`${props.membership.team._id}:${props.membership.role}`} fallback={<TeamOverview {...props} error />}><OverviewQueries {...props} /></OverviewBoundary>;
}

function OverviewQueries(props: Props) {
  const spending = useTeamSpending(props.membership);
  const args = { teamId: props.membership.team._id };
  const reports = useQuery_experimental({ query: api.reports.list, args, throwOnError: false });
  const targets = useQuery_experimental({ query: api.targets.list, args, throwOnError: false });
  const attention = useQuery_experimental({ query: api.runs.history, args: { ...args, status: "needs_attention" }, throwOnError: false });
  const error = reports.status === "error" || targets.status === "error";
  const ready = !error && reports.status === "success" && targets.status === "success";
  return <TeamOverview {...props} spending={spending} error={error} reports={ready ? reports.data : undefined} targets={ready ? targets.data : undefined} attention={attention.status === "success" ? { kind: "ready", data: attention.data } : { kind: attention.status === "error" ? "error" : "loading" }} />;
}
