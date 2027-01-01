"use client";

import { Component, type ReactNode } from "react";
import { useMutation, useQuery, useConvexConnectionState } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { CaptureScreen } from "./capture-screen";
import type { ReportActionState } from "./reports-section";

type Props = { teamId: Id<"teams">; reportId: Id<"reports">; reportTitle: string; action: ReportActionState; onBack: () => void };
class CaptureBoundary extends Component<{ children: ReactNode; onBack: () => void; disabled: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <section className="report-subsection"><h3>Session capture unavailable</h3><p role="alert">Capture permissions could not be confirmed. Previous capture data is hidden. Return to your report and use manual entry, or reload.</p><button className="button button-secondary" type="button" disabled={this.props.disabled} onClick={this.props.onBack}>Back to report</button></section> : this.props.children;
  }
}
export function ConnectedCapture(props: Props) {
  return <CaptureBoundary onBack={props.onBack} disabled={props.action.disabled}><CaptureData {...props} /></CaptureBoundary>;
}
function CaptureData(props: Props) {
  const context = useQuery(api.captures.context, { teamId: props.teamId, reportId: props.reportId });
  const connection = useConvexConnectionState();
  const save = useMutation(api.captures.save);
  const configure = useMutation(api.captures.configureTarget);
  const remove = useMutation(api.captures.remove);
  if (!connection.isWebSocketConnected) return <p role="alert">Capture stopped because the connection could not be confirmed. Return to your report or reload. Unsaved steps are discarded.</p>;
  return <CaptureScreen {...props} context={context} save={(input) => save({ teamId: props.teamId, reportId: props.reportId, ...input })} configure={(targetId, enabled) => configure({ teamId: props.teamId, targetId, enabled, installedAndAuthorized: true })} remove={(captureId) => remove({ teamId: props.teamId, captureId, reviewedDeletion: true })} />;
}
