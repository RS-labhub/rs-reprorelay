"use client";

import { useRef, useState, type FormEvent } from "react";
import { TextPanel } from "@/components/ui/text-panel";
import { Icon } from "@/components/ui/icon";

export function CreateTeamForm({ createTeam, onCreated, onCancel, onNavigationLockChange }: {
  createTeam: (name: string) => Promise<string>;
  onCreated: (teamId: string) => void;
  onCancel: () => void;
  onNavigationLockChange: (locked: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || uncertain) return;
    if (!name.trim() || name.trim().length > 80) {
      setInvalid(true);
      nameInput.current?.focus();
      return;
    }
    lock.current = true;
    onNavigationLockChange(true);
    setPending(true);
    setInvalid(false);
    try {
      const id = await createTeam(name.trim());
      onNavigationLockChange(false);
      onCreated(id);
    } catch {
      // The mutation may have committed before a response was lost. Never replay it here.
      setUncertain(true);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <TextPanel id="create-team-heading" title="Create a team" description="Give your team a shared place to review reproductions. You will become its owner." className="create-team-panel">
      <form onSubmit={submit} noValidate aria-busy={pending}>
        <div className="field">
          <label htmlFor="team-name">Team name</label>
          <input ref={nameInput} id="team-name" name="name" autoComplete="off" maxLength={80} required value={name} disabled={pending || uncertain} onChange={(event) => { setName(event.target.value); setInvalid(false); }} aria-invalid={invalid} aria-describedby={`team-name-hint${invalid ? " team-name-error" : ""}`} />
          <p id="team-name-hint" className="supporting">Use 1 to 80 characters. You can belong to up to 20 teams.</p>
          {invalid && <p id="team-name-error" className="field-error" role="alert">Enter a team name between 1 and 80 characters.</p>}
        </div>
        <p className="supporting consequence"><Icon name="shield" />Creating a team does not approve or start a browser run, or give a worker access to your team.</p>
        {uncertain && <div className="notice notice-danger" role="alert"><div><strong>Team creation was not confirmed.</strong><p>Check your team list before trying again, in case the team was created. No automatic retry was made.</p><a href="/app">Reload workspace</a></div></div>}
        <div className="form-actions">
          <button type="submit" className="button button-primary" disabled={pending || uncertain}>{pending ? "Creating team…" : uncertain ? "Check team list before retrying" : "Create team"}</button>
          <button type="button" className="button button-secondary" disabled={pending || uncertain} onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </TextPanel>
  );
}
