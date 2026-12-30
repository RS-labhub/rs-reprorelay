"use client";

import { useState } from "react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { ConfirmSettingsChange, type useSettingsAction } from "./settings-feedback";

export type DeletionContext = FunctionReturnType<typeof api.teams.deletionContext>;
export type DeleteTeamAction = (input: Omit<FunctionArgs<typeof api.teams.deleteEmpty>, "teamId">) => Promise<unknown>;
export type TeamDeletion = { kind: "loading" | "error" } | { kind: "ready"; context: DeletionContext; remove: DeleteTeamAction };
const blockers: Record<DeletionContext["blockers"][number], string> = {
  members: "Other memberships", targets: "Targets (including disabled targets)", reports: "Reports", runs: "Runs in any lifecycle state", evidence: "Evidence metadata or files (including deleted records)", proposals: "Patch proposals", invitations: "Invitations (including expired, consumed or revoked links)",
};

export function DeleteTeam({ deletion, teamId, teamName, action, onDeleted }: {
  deletion: TeamDeletion;
  teamId: string;
  teamName: string;
  action: ReturnType<typeof useSettingsAction>;
  onDeleted: () => void;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [attested, setAttested] = useState(false);
  const current = deletion.kind === "ready" && deletion.context.teamId === teamId && deletion.context.teamName === teamName;
  const eligible = current && deletion.context.canDelete && deletion.context.blockers.length === 0;
  const reset = () => { setReviewing(false); setTypedName(""); setAttested(false); };
  return <section className="invitation-controls" aria-labelledby="delete-team-heading">
    <h3 id="delete-team-heading">Delete an empty team</h3>
    <p className="supporting">Only the sole current owner can close an empty workspace. Team identity, your audit-only membership and audit history are retained, not erased. There is no restore action.</p>
    {deletion.kind === "loading" ? <p role="status" className="supporting">Checking empty-team eligibility…</p> : !current ? <p role="alert" className="supporting">Deletion eligibility is unavailable. Confirm that the reviewed backend update is installed and reload before making a decision. No deletion was started.</p> : deletion.context.blockers.length > 0 ? <><p className="supporting">Deletion is blocked by retained records. Nothing will be removed:</p><ul aria-label="Deletion blockers">{deletion.context.blockers.map(blocker => <li key={blocker}>{blockers[blocker]}</li>)}</ul><p className="supporting">This slice does not delete content to make a team empty. Non-empty archive and cascade handling require a separate lifecycle policy.</p></> : <p className="supporting">No other memberships, targets, reports, runs, evidence, proposals or invitations were found. Convex checks again atomically when you confirm.</p>}
    <div className="form-actions"><button type="button" className="button button-danger-outline" disabled={!eligible || action.disabled} onClick={() => { setTypedName(""); setAttested(false); setReviewing(true); }}>Delete empty team</button></div>
    {reviewing && eligible && !action.problem?.blocked && <ConfirmSettingsChange title="Delete this empty team?" confirmLabel="Confirm team deletion" pendingLabel="Deleting empty team…" pending={action.pending} confirmDisabled={!attested || typedName !== teamName || action.disabled} onCancel={reset} onConfirm={async () => {
      if (deletion.kind !== "ready" || !attested || typedName !== teamName) return;
      const deleted = await action.perform(() => deletion.remove({ expectedTeamName: teamName, typedTeamName: typedName, deletionReviewed: true }), "Empty-team deletion was confirmed.");
      reset(); if (deleted) onDeleted();
    }}>
      <p>Team: <strong>{teamName}</strong></p><code>{teamId}</code>
      <p>This permanently closes this empty workspace for normal use and removes it from active team lists. A deletion record and your audit-only membership remain so history is not silently discarded.</p>
      <p>No content is cascaded, storage erased, work cancelled or external browser stopped. There is no restore action in this slice.</p>
      <div className="field"><label htmlFor="delete-team-name">Type the exact team name</label><input id="delete-team-name" value={typedName} maxLength={80} autoComplete="off" spellCheck={false} disabled={action.pending} onChange={event => { setTypedName(event.target.value); setAttested(false); }} /></div>
      <label className="attestation"><input type="checkbox" checked={attested} disabled={action.pending} onChange={event => setAttested(event.target.checked)} />I understand this closes this empty workspace and retains its audit history.</label>
    </ConfirmSettingsChange>}
  </section>;
}
