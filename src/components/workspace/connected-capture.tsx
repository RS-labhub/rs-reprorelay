"use client";

import { Component, type ReactNode } from "react";
import { useMutation, useQuery_experimental, useConvexConnectionState } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { CaptureScreen } from "./capture-screen";
import type { ReportActionState } from "./reports-section";

type Props = { teamId: Id<"teams">; reportId: Id<"reports">; reportTitle: string; action: ReportActionState; onBack: () => void };
function CaptureUnavailable({ onBack, disabled }: { onBack: () => void; disabled: boolean }) {
  return <section className="report-subsection"><h3>Session capture unavailable</h3><p role="alert">Capture or your access could not be confirmed. Unsaved steps are discarded. Return to your report to enter steps manually, or reload the workspace.</p><div className="form-actions"><button className="button button-secondary" type="button" disabled={disabled} onClick={onBack}>Back to report</button></div></section>;
}
class CaptureBoundary extends Component<{ children: ReactNode; onBack: () => void; disabled: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <CaptureUnavailable onBack={this.props.onBack} disabled={this.props.disabled} /> : this.props.children;
  }
}
export function ConnectedCapture(props: Props) {
  return <CaptureBoundary key={`${props.teamId}:${props.reportId}`} onBack={props.onBack} disabled={props.action.disabled}><CaptureData {...props} /></CaptureBoundary>;
}
function CaptureData(props: Props) {
  const result = useQuery_experimental({ query: api.captures.context, args: { teamId: props.teamId, reportId: props.reportId }, throwOnError: false });
  const connection = useConvexConnectionState();
  const save = useMutation(api.captures.save);
  const configure = useMutation(api.captures.configureTarget);
  const remove = useMutation(api.captures.remove);
  if (!connection.isWebSocketConnected || result.status === "error") return <CaptureUnavailable onBack={props.onBack} disabled={props.action.disabled} />;
  return <CaptureScreen {...props} context={result.status === "success" ? result.data : undefined} save={(input) => save({ teamId: props.teamId, reportId: props.reportId, ...input })} configure={(targetId, enabled) => configure({ teamId: props.teamId, targetId, enabled, installedAndAuthorized: true })} remove={(captureId) => remove({ teamId: props.teamId, captureId, reviewedDeletion: true })} />;
}
