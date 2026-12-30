"use client";

import { useState } from "react";
import { ConfirmSettingsChange, type useSettingsAction } from "./settings-feedback";

export type LeaveTeamAction = (input: { expectedTeamName: string; leaveReviewed: boolean }) => Promise<unknown>;

export function LeaveTeam({ teamName, teamId, lastOwner, action, leave, onLeft }: {
  teamName: string;
  teamId: string;
  lastOwner: boolean;
  action: ReturnType<typeof useSettingsAction>;
  leave: LeaveTeamAction;
  onLeft: () => void;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [attested, setAttested] = useState(false);
  return <section className="invitation-controls" aria-labelledby="leave-team-heading">
    <h3 id="leave-team-heading">Leave this team</h3>
    <p className="supporting">Remove only your membership. The team and its reports, runs and evidence remain available to other authorized members.</p>
    {lastOwner && <p className="supporting">You are the last owner. Grant owner access to another trusted member before leaving.</p>}
    <div className="form-actions"><button type="button" className="button button-danger-outline" disabled={lastOwner || action.disabled} onClick={() => { setAttested(false); setReviewing(true); }}>Leave team</button></div>
    {reviewing && !lastOwner && !action.problem?.blocked && <ConfirmSettingsChange title="Leave this team?" confirmLabel="Confirm leaving team" pendingLabel="Leaving team…" pending={action.pending} confirmDisabled={!attested} onCancel={() => { setReviewing(false); setAttested(false); }} onConfirm={async () => {
      if (!attested) return;
      const left = await action.perform(() => leave({ expectedTeamName: teamName, leaveReviewed: true }), "Your departure was confirmed.");
      setReviewing(false); setAttested(false); if (left) onLeft();
    }}>
      <p>Team: <strong>{teamName}</strong></p><code>{teamId}</code>
      <p>You will lose access to this team&apos;s records and future authorized operations. Returning requires a new owner-authorized grant or invitation.</p>
      <p>Leaving does not delete team data, cancel queued work, undo prior approvals or guarantee termination of an already-running external browser.</p>
      <label className="attestation"><input type="checkbox" checked={attested} disabled={action.pending} onChange={event => setAttested(event.target.checked)} />I understand that this removes my own access to this team.</label>
    </ConfirmSettingsChange>}
  </section>;
}
