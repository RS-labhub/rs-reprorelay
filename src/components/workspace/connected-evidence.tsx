"use client";

import { Component, type ReactNode } from "react";
import { useMutation, useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { EvidenceSection, EvidenceUnavailable, type EvidenceAction } from "./evidence-section";
import type { RunInspectionData, VisibleMembership } from "./types";

type Props = { membership: VisibleMembership; runId: RunInspectionData["run"]["runId"]; action: EvidenceAction };
class EvidenceBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <EvidenceUnavailable /> : this.props.children; }
}

export function ConnectedEvidence(props: Props) {
  return <EvidenceBoundary key={`${props.membership.team._id}:${props.membership.role}:${props.runId}`}><EvidenceData {...props} /></EvidenceBoundary>;
}

function EvidenceData({ membership, runId, action }: Props) {
  const teamId = membership.team._id;
  const result = useQuery_experimental({ query: api.evidence.list, args: { teamId, runId }, throwOnError: false });
  const upload = useMutation(api.evidence.upload);
  const read = useMutation(api.evidence.read);
  const share = useMutation(api.evidence.reviewAndShare);
  const remove = useMutation(api.evidence.remove);
  return <EvidenceSection membership={membership} runId={runId} action={action} state={result.status === "success" ? { kind: "ready", data: result.data } : { kind: result.status === "error" ? "error" : "loading" }} actions={{ upload: (png) => upload({ teamId, runId, png }), read: (evidenceId) => read({ teamId, evidenceId }), share: (evidenceId, redactedPng) => share({ teamId, evidenceId, redactedPng, reviewedForSensitiveData: true, shareWithTeam: true }), remove: (evidenceId) => remove({ teamId, evidenceId }) }} />;
}
