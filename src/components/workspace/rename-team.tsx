"use client";

import { useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/ui/icon";
import { SettingsFeedback, useSettingsAction } from "./settings-feedback";
import type { VisibleMembership, WorkspaceScreenProps } from "./types";

export function RenameTeam({ membership, rename, locked, onNavigationLockChange }: {
  membership: VisibleMembership;
  rename: NonNullable<WorkspaceScreenProps["renameTeam"]>;
  locked: boolean;
  onNavigationLockChange: (locked: boolean) => void;
}) {
  const { team } = membership;
  const action = useSettingsAction(onNavigationLockChange, "Team name controls");
  const [draft, setDraft] = useState<{ source: string; value: string } | null>(null);
  const [invalid, setInvalid] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = draft && (draft.source === team.name || action.disabled);
  const disabled = locked || action.disabled;

  function close() {
    setDraft(null);
    setInvalid(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !draft || draft.source !== team.name) return;
    const name = draft.value.trim();
    if (!name || name.length > 80) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    if (await action.perform(() => rename({ teamId: team._id, expectedTeamName: draft.source, name }), "Team name updated.")) close();
  }

  if (action.problem?.denied) return <SettingsFeedback action={action} />;

  return <div className="team-name-control">
    {editing ? <form className="team-rename-form" aria-label="Rename team" aria-busy={action.pending} onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="rename-team-name">Team name</label>
        <input ref={input} id="rename-team-name" name="name" autoComplete="off" maxLength={80} required value={draft.value} disabled={disabled} aria-invalid={invalid} aria-describedby={`rename-team-hint${invalid ? " rename-team-error" : ""}`} onChange={event => { setDraft({ ...draft, value: event.target.value }); setInvalid(false); }} onKeyDown={event => { if (event.key === "Escape" && !disabled) { event.preventDefault(); close(); } }} />
        <p id="rename-team-hint" className="supporting">Use 1 to 80 characters. The team ID and everyone’s access stay the same.</p>
        {invalid && <p id="rename-team-error" className="field-error" role="alert">Enter a team name between 1 and 80 characters.</p>}
      </div>
      <div className="form-actions"><button type="submit" className="button button-primary" disabled={disabled || draft.value.trim() === draft.source}>{action.pending ? "Saving name…" : "Save name"}</button><button type="button" className="button button-secondary" disabled={disabled} onClick={close}>Cancel</button></div>
    </form> : <div className="team-name-display"><span>{team.name}</span><button ref={trigger} type="button" className="button team-rename-trigger" aria-label="Rename team" title="Rename team" disabled={disabled} onClick={() => { setInvalid(false); setDraft({ source: team.name, value: team.name }); requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); }); }}><Icon name="pencil" /></button></div>}
    <SettingsFeedback action={action} />
  </div>;
}
