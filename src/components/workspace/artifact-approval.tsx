"use client";

import { useEffect, useState } from "react";
import { useConvexAuth, useConvexConnectionState, useMutation, useQuery_experimental } from "convex/react";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { api } from "../../../convex/_generated/api";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { artifactComparison, type ArtifactDeliveryRequest } from "@/lib/domain/artifact-delivery";
import { AppMark } from "@/components/ui/app-mark";
import { TextPanel } from "@/components/ui/text-panel";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { ConfirmSettingsChange, SettingsFeedback, useSettingsAction } from "./settings-feedback";

type Preview = FunctionReturnType<typeof api.artifactDelivery.inspect>;
type Actions = { authorize: () => Promise<unknown>; revoke: () => Promise<unknown> };
const args = (request: ArtifactDeliveryRequest) => request as FunctionArgs<typeof api.artifactDelivery.inspect>;

export function ConnectedArtifactApproval({ request }: { request: ArtifactDeliveryRequest }) {
  const { user } = useAuth();
  const auth = useConvexAuth();
  const connection = useConvexConnectionState();
  if (!user || !auth.isAuthenticated || !connection.isWebSocketConnected) return <ArtifactApprovalUnavailable />;
  return <ArtifactApprovalData key={user.id} request={request} />;
}
function ArtifactApprovalData({ request }: { request: ArtifactDeliveryRequest }) {
  const preview = useQuery_experimental({ query: api.artifactDelivery.inspect, args: args(request), throwOnError: false });
  const authorize = useMutation(api.artifactDelivery.authorize);
  const revoke = useMutation(api.artifactDelivery.revoke);
  // Current role and original membership ID are observed independently of the grant preview.
  const memberships = useQuery_experimental({ query: api.teams.mine, args: {}, throwOnError: false });
  if (preview.status === "error" || memberships.status === "error") return <ArtifactApprovalUnavailable />;
  if (preview.status !== "success" || memberships.status !== "success") return <p role="status">Checking artifact delivery access...</p>;
  const member = memberships.data.find(({ team }) => team?._id === request.teamId);
  if (!member || !["developer", "admin", "owner"].includes(member.role)) return <ArtifactApprovalUnavailable />;
  return <ArtifactApprovalView key={JSON.stringify([request, member, preview.data])} request={request} preview={preview.data} actions={{ authorize: () => authorize({ ...args(request), authorizeQuarantine: true, acknowledgeAdminAccess: true }), revoke: () => revoke({ teamId: args(request).teamId, requestHash: request.requestHash }) }} />;
}
export function ArtifactApprovalUnavailable() {
  return <main className="workspace-main"><TextPanel id="artifact-unavailable" title="Artifact delivery unavailable"><p role="alert">Your sign-in, current membership or completed run could not be confirmed. Details are hidden. Reconnect and reopen the exact link from your worker command.</p><a className="button button-secondary" href="/app">Open workspace</a></TextPanel></main>;
}

export function ArtifactApprovalView({ request, preview, actions }: { request: ArtifactDeliveryRequest; preview: Preview; actions: Actions }) {
  const [attested, setAttested] = useState(false);
  const [confirm, setConfirm] = useState<"authorize" | "revoke">();
  const [now, setNow] = useState(Date.now);
  const action = useSettingsAction(undefined, "Artifact delivery", {
    EXPLICIT_UPLOAD_REQUIRED: "Confirm the exact file and quarantine access before authorizing delivery.",
  });
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (!action.disabled) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [action.disabled]);
  const expired = preview.grant.expiresAt !== null && now >= preview.grant.expiresAt;
  const upload = request.purpose === "upload";
  const eligible = preview.grant.state === "unapproved" && !expired;
  return <main className="workspace-main" style={{ maxWidth: 760, margin: "0 auto", padding: 24 }}>
    <div className="settings-toolbar"><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><AppMark size={28} /><span><span className="sr-only">R</span>&apos;s ReproRelay</span></span><ThemeToggle /></div>
    <TextPanel id="artifact-approval" title={upload ? "Authorize screenshot delivery" : "Reconcile screenshot delivery"}>
      <p>Compare this phrase with your worker command: <strong className="mono">{artifactComparison(request.requestHash)}</strong>.</p>
      <p>Team: <strong>{preview.teamName}</strong>, <code className="wrap-identifier">{request.teamId}</code>.</p><p>Report: <strong>{preview.reportTitle}</strong></p>
      <p>Run <code className="wrap-identifier">{request.runId}</code>, step {request.step + 1}.</p><p>Approved expectation: {preview.expected}</p>
      <p className="supporting">Exact prepared-image fingerprint: <code className="wrap-identifier">{request.digest}</code></p>
      <p>{upload ? "This grants one attempt to send this exact screenshot to quarantine for ten minutes. Current admins and owners can inspect it. A different admin or owner must review and explicitly share it with the team." : "This grants metadata-only status access for ten minutes. It cannot upload an image, replay an earlier attempt or authorize sharing. A missing record is not permission to upload again."}</p>
      <p className="supporting">Only authorize a command you started. This page receives no screenshot pixels or worker credentials. Delivery does not prove capture provenance or verify a fix.</p>
      <SettingsFeedback action={action} />
      {action.problem?.blocked ? <p role="alert">Approval may have been saved. Reload this page to inspect its current grant; do not repeat the approval or upload.</p> : eligible ? <>
        <label className="attestation queue-attestation"><input type="checkbox" checked={attested} disabled={action.disabled} onChange={event => setAttested(event.target.checked)} /><span>I compared the phrase and exact team, run, step and fingerprint with my command. {upload ? "I authorize quarantine delivery and acknowledge current admin/owner access." : "I authorize metadata-only reconciliation."}</span></label>
        <button type="button" className="button button-primary" disabled={!attested || action.disabled} onClick={() => setConfirm("authorize")}>{upload ? "Review delivery authorization" : "Review reconciliation access"}</button>
      </> : <p role="status">{expired ? "This grant has expired. It was not renewed." : preview.grant.state === "revoked" ? "This grant was revoked." : preview.grant.state === "used" ? "The upload grant was consumed. Use metadata reconciliation to inspect delivery." : "Authorization is recorded. Return to your command and press Enter once to continue."}</p>}
      {!expired && preview.grant.state !== "unapproved" && preview.grant.state !== "revoked" && !action.problem?.blocked && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => setConfirm("revoke")}>Revoke delivery access</button>}
      {!action.disabled && <p><a href="/app">Return to workspace</a></p>}
      {confirm && !action.problem?.blocked && <ConfirmSettingsChange title={confirm === "revoke" ? "Revoke this delivery access?" : upload ? "Authorize this exact screenshot?" : "Authorize metadata reconciliation?"} confirmLabel={confirm === "revoke" ? "Confirm access revocation" : "Confirm artifact authorization"} intent={confirm === "revoke" ? "danger" : "primary"} pending={action.pending} onCancel={() => setConfirm(undefined)} onConfirm={() => {
        if (action.disabled || confirm === "authorize" && (!attested || !eligible)) return;
        void action.perform(confirm === "revoke" ? actions.revoke : actions.authorize, confirm === "revoke" ? "Access revoked. An already committed upload remains subject to evidence review." : "Authorization recorded. Return to your command and continue once.").then(() => setConfirm(undefined));
      }}><p>{preview.teamName}, run <code className="wrap-identifier">{request.runId}</code>, step {request.step + 1}.</p><p>{confirm === "revoke" ? "Revocation prevents future grant use. It cannot undo an upload that already committed." : upload ? "The worker can send only the image with the reviewed fingerprint. The image remains quarantined until independent sharing review." : "The worker can read only delivery metadata for this selection. No pixels can be uploaded through this grant."}</p></ConfirmSettingsChange>}
    </TextPanel>
  </main>;
}
