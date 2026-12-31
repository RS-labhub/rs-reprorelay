"use client";

import { useRef, useState, type FormEvent } from "react";
import { can } from "@/lib/domain/permissions";
import { publicOrigin } from "@/lib/domain/plan";
import { TextPanel } from "@/components/ui/text-panel";
import type { TeamTargets, VisibleMembership } from "./types";
import { ConfirmSettingsChange, SettingsFeedback, useSettingsAction } from "./settings-feedback";

export type TargetActions = {
  register: (input: { name: string; origin: string; authorizedToTest: boolean }) => Promise<unknown>;
  setEnabled: (targetId: TeamTargets[number]["_id"], enabled: boolean) => Promise<unknown>;
};

export function TargetSettings({ membership, targets, actions, onNavigationLockChange }: { membership: VisibleMembership; targets: TeamTargets | undefined; actions: TargetActions; onNavigationLockChange?: (locked: boolean) => void }) {
  const action = useSettingsAction(onNavigationLockChange);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [origin, setOrigin] = useState("");
  const [attested, setAttested] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [review, setReview] = useState<TeamTargets[number]>();
  const nameInput = useRef<HTMLInputElement>(null);
  const manager = can(membership.role, "target:manage");
  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim() || name.trim().length > 80) next.name = "Enter a target name between 1 and 80 characters.";
    let normalized = "";
    try { normalized = publicOrigin(origin.trim()); } catch { next.origin = "Use an exact public HTTPS origin, without credentials, a custom port, a path, query, or fragment."; }
    if (normalized && targets?.some((target) => target.origin === normalized)) next.origin = "This origin is already registered. Review its existing target instead.";
    if (!attested) next.attestation = "Confirm your team's authorization to test this application.";
    setErrors(next);
    if (Object.keys(next).length) { document.getElementById(next.name ? "target-name" : next.origin ? "target-origin" : "target-attestation")?.focus(); return; }
    if (await action.perform(() => actions.register({ name: name.trim(), origin: normalized, authorizedToTest: attested }), "Authorized target registered and enabled. No browser run was started.")) { setAdding(false); setName(""); setOrigin(""); setAttested(false); }
  }
  if (action.problem?.denied) return <SettingsFeedback action={action} />;
  return <TextPanel id="approved-targets" title="Registered origins" focusableHeading description="Exact application origins your team is authorized to test. Registration does not approve or start a browser run.">
    <div className="settings-toolbar"><p className="supporting">{targets ? `${targets.length} of 50 target slots used` : "Checking approved targets…"}</p>{manager && targets && !adding && <button type="button" className="button button-primary" disabled={action.disabled || targets.length >= 50} onClick={() => { setAdding(true); requestAnimationFrame(() => nameInput.current?.focus()); }}>Register target</button>}</div>
    {!manager && <p className="settings-permission supporting">Read-only access. An admin or owner must register or enable targets.</p>}
    <SettingsFeedback action={action} />
    {targets === undefined ? <p role="status" aria-busy="true">Loading approved targets…</p> : !targets.length ? <div className="settings-empty"><h3>No approved targets yet</h3><p className="supporting">{manager ? "Register an application your team owns or has permission to test." : "Ask an admin or owner to register an authorized application."}</p></div> : <ul className="settings-list" aria-label="Team targets">{targets.map((target) => <li className="settings-row" key={target._id}><div className="settings-row-content"><h3>{target.name}</h3><code>{target.origin}</code></div><span className={`target-status ${target.enabled ? "target-enabled" : ""}`}>{target.enabled ? "Enabled" : "Disabled"}</span>{manager && <button type="button" className="button button-secondary" disabled={action.disabled} aria-label={`${target.enabled ? "Disable" : "Enable"} ${target.name}`} onClick={() => setReview(target)}>{target.enabled ? "Disable" : "Enable"}</button>}</li>)}</ul>}
    {adding && manager && targets && <form className="settings-form" onSubmit={register} noValidate aria-labelledby="register-target-title" aria-busy={action.pending}>
      <h3 id="register-target-title">Register an authorized application</h3>
      <p className="supporting">Registration lets your team request runs against this exact origin. It does not verify ownership or provide complete network isolation. No request is sent to this application during registration.</p>
      {Object.keys(errors).length > 1 && <p className="field-error" role="alert">Review the {Object.keys(errors).length} marked fields below. No target was registered.</p>}
      <fieldset disabled={action.disabled}>
        <div className="field"><label htmlFor="target-name">Target name</label><input ref={nameInput} id="target-name" name="name" autoComplete="off" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} required aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "target-name-error" : undefined} />{errors.name && <p className="field-error" id="target-name-error" role="alert">{errors.name}</p>}</div>
        <div className="field"><label htmlFor="target-origin">Application origin</label><input id="target-origin" name="origin" type="url" autoComplete="off" spellCheck={false} maxLength={2048} value={origin} onChange={(event) => setOrigin(event.target.value)} required aria-invalid={Boolean(errors.origin)} aria-describedby={`target-origin-hint${errors.origin ? " target-origin-error" : ""}`} /><p id="target-origin-hint" className="supporting">Public HTTPS origins only. Localhost, IP addresses, paths, query strings, fragments, credentials, and custom ports are not supported.</p>{errors.origin && <p className="field-error" id="target-origin-error" role="alert">{errors.origin}</p>}</div>
        <div className="field"><label className="attestation" htmlFor="target-attestation"><input id="target-attestation" name="authorizedToTest" type="checkbox" checked={attested} onChange={(event) => setAttested(event.target.checked)} required aria-invalid={Boolean(errors.attestation)} aria-describedby={errors.attestation ? "target-attestation-error" : undefined} /><span>I confirm that this team owns or is explicitly authorized to test this application.</span></label>{errors.attestation && <p role="alert" className="field-error" id="target-attestation-error">{errors.attestation}</p>}</div>
        <div className="form-actions"><button type="submit" className="button button-primary" disabled={action.disabled}>{action.pending ? "Registering target…" : "Register authorized target"}</button><button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setAdding(false); setName(""); setOrigin(""); setAttested(false); setErrors({}); }}>Cancel</button></div>
      </fieldset>
    </form>}
    <p className="supporting settings-footnote">Disabling prevents further run approvals, workers picking up queued runs and results being saved for this target. It does not guarantee that an already-running external browser stops immediately.</p>
    {review && <ConfirmSettingsChange title={review.enabled ? "Disable this target?" : "Enable this target?"} confirmLabel={review.enabled ? "Disable target" : "Enable target"} pending={action.pending} onCancel={() => setReview(undefined)} onConfirm={async () => { const target = review; await action.perform(() => actions.setEnabled(target._id, !target.enabled), target.enabled ? "Target disabled." : "Target enabled. No browser run was started."); setReview(undefined); }}><p>Team: <strong>{membership.team.name}</strong></p><p><strong>{review.name}</strong></p><code>{review.origin}</code><p>{review.enabled ? "Further run approvals, workers picking up queued runs and results being saved will be blocked while this target is disabled. Existing browser sessions are not automatically stopped." : "Enable only while your team's authorization to test remains valid. Eligible previously approved queued runs may be picked up again. This does not create a new approval or start a browser."}</p></ConfirmSettingsChange>}
  </TextPanel>;
}
