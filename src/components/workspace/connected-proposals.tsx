"use client";

import { Component, useState, type ReactNode } from "react";
import { useMutation, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ProposalsSection, ProposalsUnavailable, type ProposalAction } from "./proposals-section";
import type { ProposalEntry, RunInspectionData, VisibleMembership } from "./types";

type Props = { membership: VisibleMembership; runId: RunInspectionData["run"]["runId"]; action: ProposalAction };
class ProposalsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <ProposalsUnavailable /> : this.props.children; }
}

export function ConnectedProposals(props: Props) {
  return <ProposalsBoundary key={`${props.membership.team._id}:${props.membership.role}:${props.runId}`}><ProposalQueries {...props} /></ProposalsBoundary>;
}

function ProposalQueries({ membership, runId, action }: Props) {
  const [selected, setSelected] = useState<ProposalEntry["proposalId"]>();
  const teamId = membership.team._id;
  const list = useQuery_experimental({ query: api.proposals.forRun, args: selected ? "skip" : { teamId, runId }, throwOnError: false });
  const detail = useQuery_experimental({ query: api.proposals.inspect, args: selected ? { teamId, runId, proposalId: selected } : "skip", throwOnError: false });
  const review = useMutation(api.proposals.review);
  return <ProposalsSection membership={membership} runId={runId} selected={selected} onSelect={setSelected} action={action} review={(input) => review(input)} list={list.status === "success" ? { kind: "ready", data: list.data } : { kind: list.status === "error" ? "error" : "loading" }} detail={detail.status === "success" ? { kind: "ready", data: detail.data } : { kind: detail.status === "error" ? "error" : "loading" }} />;
}
