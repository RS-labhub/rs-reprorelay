"use client";

import { Component, type ReactNode } from "react";
import { useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { FactorySection, FactoryUnavailable, type FactoryProps } from "./factory-section";

class FactoryBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <FactoryUnavailable /> : this.props.children; }
}

export function ConnectedFactory(props: FactoryProps) {
  return <FactoryBoundary key={`${props.membership.team._id}:${props.membership.role}`}><FactoryQueries {...props} /></FactoryBoundary>;
}

function FactoryQueries(props: FactoryProps) {
  const args = { teamId: props.membership.team._id };
  const targets = useQuery_experimental({ query: api.targets.list, args, throwOnError: false });
  const reports = useQuery_experimental({ query: api.reports.list, args, throwOnError: false });
  const queue = useQuery_experimental({ query: api.runs.queue, args, throwOnError: false });
  const dispatch = useQuery_experimental({ query: api.dispatch.overview, args, throwOnError: false });
  if (targets.status === "error" || reports.status === "error" || queue.status === "error") return <FactoryUnavailable />;
  const data = targets.status === "success" && reports.status === "success" && queue.status === "success" ? { targets: targets.data, reports: reports.data, queue: queue.data, dispatch: dispatch.status === "success" ? dispatch.data : dispatch.status === "error" ? null : undefined } : undefined;
  return <FactorySection {...props} data={data} />;
}
