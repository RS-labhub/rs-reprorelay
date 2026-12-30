"use client";

import { Component, useState, type ReactNode } from "react";
import { useMutation, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { VerificationSection, VerificationUnavailable } from "./verification-section";
import type { ProposalAction } from "./proposals-section";
import type { RunInspectionData, VisibleMembership } from "./types";

type Props = { membership: VisibleMembership; runId: RunInspectionData["run"]["runId"]; action: ProposalAction };
class VerificationBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <VerificationUnavailable /> : this.props.children; }
}
export function ConnectedVerification(props: Props) {
  return <VerificationBoundary key={`${props.membership.team._id}:${props.membership.role}:${props.runId}`}><VerificationQueries {...props} /></VerificationBoundary>;
}
function VerificationQueries({ membership, runId, action }: Props) {
  const [selected, setSelected] = useState<typeof runId>();
  const data = useQuery_experimental({ query: api.verification.context, args: { teamId: membership.team._id, runId, ...(selected ? { verificationId: selected } : {}) }, throwOnError: false });
  const request = useMutation(api.verification.request);
  return <VerificationSection membership={membership} runId={runId} selected={selected} onSelect={setSelected} action={action} request={(args) => request(args)} state={data.status === "success" ? { kind: "ready", data: data.data } : { kind: data.status === "error" ? "error" : "loading" }} />;
}
