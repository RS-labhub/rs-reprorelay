"use client";

import { Component, useState, type ReactNode } from "react";
import { useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { RunState } from "@/lib/domain/run-inspection";
import { RunsSection, RunsUnavailable } from "./runs-section";
import type { RunInspectionData, VisibleMembership } from "./types";
import { SettingsFeedback, useSettingsAction } from "./settings-feedback";
import { evidenceMessages } from "./evidence-section";
import { ConnectedEvidence } from "./connected-evidence";
import { ConnectedProposals } from "./connected-proposals";
import { proposalMessages } from "./proposals-section";
import { ConnectedVerification } from "./connected-verification";
import { verificationMessages } from "./verification-section";

const reviewMessages = { ...evidenceMessages, ...proposalMessages, ...verificationMessages, INVALID_STATE: "This evidence or proposal record changed state. Reload and inspect its current metadata before another action.", INDEPENDENT_REVIEW_REQUIRED: "A different current admin or owner must review this record. Reload and confirm the proposer/uploader and your session." };

class RunsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <RunsUnavailable /> : this.props.children; }
}

export function ConnectedRuns({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange?: (locked: boolean) => void }) {
  return <RunsBoundary key={`${membership.team._id}:${membership.role}`}><RunQueries membership={membership} onNavigationLockChange={onNavigationLockChange} /></RunsBoundary>;
}

function RunQueries({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange?: (locked: boolean) => void }) {
  const action = useSettingsAction(onNavigationLockChange, "Run review records", reviewMessages);
  const [status, setStatus] = useState<RunState>("completed");
  const [selected, setSelected] = useState<RunInspectionData["run"]["runId"]>();
  const history = useQuery_experimental({ query: api.runs.history, args: selected ? "skip" : { teamId: membership.team._id, status }, throwOnError: false });
  const detail = useQuery_experimental({ query: api.runs.inspect, args: selected ? { teamId: membership.team._id, runId: selected } : "skip", throwOnError: false });
  return <RunsSection membership={membership} status={status} onStatusChange={setStatus} selected={selected} onSelect={setSelected} disabled={action.disabled} denied={Boolean(action.problem?.denied)} feedback={<SettingsFeedback action={action} />} renderEvidence={(run) => <ConnectedEvidence membership={membership} runId={run.runId} action={action} />} renderProposals={(run) => <ConnectedProposals membership={membership} runId={run.runId} action={action} />} renderVerification={(run) => <ConnectedVerification membership={membership} runId={run.runId} action={action} />} history={history.status === "success" ? { kind: "ready", data: history.data } : { kind: history.status === "error" ? "error" : "loading" }} detail={detail.status === "success" ? { kind: "ready", data: detail.data } : { kind: detail.status === "error" ? "error" : "loading" }} />;
}
