"use client";

import { Component, useState, type ReactNode } from "react";
import { useQuery_experimental } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { RunHistoryFilter } from "@/lib/domain/run-inspection";
import { RunsSection, RunsUnavailable } from "./runs-section";
import type { RunInspectionData, VisibleMembership } from "./types";
import { SettingsFeedback, useSettingsAction } from "./settings-feedback";
import { evidenceMessages } from "./evidence-section";
import { ConnectedEvidence } from "./connected-evidence";
import { ConnectedProposals } from "./connected-proposals";
import { proposalMessages } from "./proposals-section";
import { ConnectedVerification } from "./connected-verification";
import { verificationMessages } from "./verification-section";
import { useRecordNavigation } from "./record-navigation";
import { ConnectedRunExecution } from "./run-execution";
import { ConnectedRecordedObservation } from "./recorded-observation";
import { ConnectedReplayVideo } from "./connected-replay-video";
import { videoMessages } from "./replay-video";

const reviewMessages = { ...videoMessages, ...evidenceMessages, ...proposalMessages, ...verificationMessages, INVALID_STATE: "This record has changed. Reload and review its current status before another action.", INDEPENDENT_REVIEW_REQUIRED: "A different admin or owner must review this record. Ask a teammate who did not submit the proposal or upload the evidence." };

class RunsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <RunsUnavailable /> : this.props.children; }
}

export function ConnectedRuns({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange?: (locked: boolean) => void }) {
  return <RunsBoundary key={`${membership.team._id}:${membership.role}`}><RunQueries membership={membership} onNavigationLockChange={onNavigationLockChange} /></RunsBoundary>;
}

function RunQueries({ membership, onNavigationLockChange }: { membership: VisibleMembership; onNavigationLockChange?: (locked: boolean) => void }) {
  const navigation = useRecordNavigation();
  const action = useSettingsAction(onNavigationLockChange, "Run review records", reviewMessages);
  const [status, setStatus] = useState<RunHistoryFilter>("completed");
  const [localSelected, setLocalSelected] = useState<RunInspectionData["run"]["runId"]>();
  const selected = navigation ? navigation.runId : localSelected;
  const setSelected = navigation ? navigation.openRun : setLocalSelected;
  const history = useQuery_experimental({ query: api.runs.history, args: selected ? "skip" : { teamId: membership.team._id, status }, throwOnError: false });
  const detail = useQuery_experimental({ query: api.runs.inspect, args: selected ? { teamId: membership.team._id, runId: selected } : "skip", throwOnError: false });
  const reference = useQuery_experimental({ query: api.runs.get, args: navigation && selected ? { runId: selected } : "skip", throwOnError: false });
  const linkedReport = reference.status === "success" && reference.data._id === selected && reference.data.teamId === membership.team._id && detail.status === "success" && detail.data.run.runId === selected && detail.data.run.teamId === membership.team._id && detail.data.run.report && reference.data.status === detail.data.run.status ? reference.data.reportId : undefined;
  return <RunsSection membership={membership} renderObservation={(run) => <ConnectedRecordedObservation membership={membership} run={run} />} renderExecution={(run) => <ConnectedRunExecution key={`${run.runId}:${membership.role}`} membership={membership} run={run} disabled={action.disabled} />} status={status} onStatusChange={setStatus} selected={selected} onSelect={setSelected} disabled={action.disabled} denied={Boolean(action.problem?.denied)} feedback={<SettingsFeedback action={action} />} relatedNavigation={navigation && <div className="form-actions">{linkedReport && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => navigation.openReport(linkedReport)}>Back to report</button>}{detail.status === "success" && detail.data.run.status === "awaiting_approval" && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => navigation.openQueue(selected)}>Review in approval queue</button>}</div>} renderEvidence={(run) => <>{run.recordVideo && <ConnectedReplayVideo membership={membership} runId={run.runId} action={action} />}<ConnectedEvidence membership={membership} runId={run.runId} action={action} /></>} renderProposals={(run) => <ConnectedProposals membership={membership} runId={run.runId} action={action} />} renderVerification={(run) => <ConnectedVerification membership={membership} runId={run.runId} action={action} />} history={history.status === "success" ? { kind: "ready", data: history.data } : { kind: history.status === "error" ? "error" : "loading" }} detail={detail.status === "success" ? { kind: "ready", data: detail.data } : { kind: detail.status === "error" ? "error" : "loading" }} />;
}
