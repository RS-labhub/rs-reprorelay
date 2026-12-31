"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { ProviderIcon } from "./provider-icon";
import s from "./account.module.css";

type FormKind = "address" | "code" | "sign-in" | "sign-up" | "new-password";
const SubmissionContext = createContext<{ pending: boolean; start: () => boolean } | null>(null);

function PasswordField({ label, id, name, autoComplete, minLength, placeholder, pending }: { label: string; id: string; name: string; autoComplete: "current-password" | "new-password"; minLength: number; placeholder?: string; pending: boolean }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const reset = () => setVisible(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  const revealed = visible && !pending;
  const subject = name === "confirmPassword" ? "password confirmation" : "password";
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className={s.passwordInput}>
      <input id={id} name={name} type={revealed ? "text" : "password"} autoComplete={autoComplete} required minLength={minLength} maxLength={256} placeholder={placeholder} />
      <button className={s.passwordToggle} type="button" aria-label={`${revealed ? "Hide" : "Show"} ${subject}`} aria-controls={id} aria-pressed={revealed} disabled={pending} onClick={() => setVisible(value => !value)}><Icon name={revealed ? "eyeOff" : "eye"} width={20} height={20} /></button>
    </div>
  </div>;
}

export function AccountFormGroup({ children }: { children: ReactNode }) {
  const submitted = useRef(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const reset = () => { submitted.current = false; setPending(false); };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return <SubmissionContext.Provider value={{ pending, start: () => {
    if (submitted.current) return false;
    submitted.current = true;
    setPending(true);
    return true;
  } }}><section aria-busy={pending}>{children}</section></SubmissionContext.Provider>;
}

export function AccountForm({ action, label, kind, invalid, compact, provider }: { action: string; label: string; kind?: FormKind; invalid?: boolean; compact?: boolean; provider?: "google" | "github" }) {
  const [pending, setPending] = useState(false);
  const group = useContext(SubmissionContext);
  const logout = action === "/sign-out";
  useEffect(() => {
    const reset = () => setPending(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return <form method="post" action={action} aria-busy={pending} onSubmit={event => {
    if (pending || (group && !group.start())) return event.preventDefault();
    setPending(true);
  }}>
    {kind === "sign-up" && <div className="field"><label htmlFor="account-name">Full name</label>
      <input id="account-name" name="name" autoComplete="name" required maxLength={120} />
    </div>}
    {kind && kind !== "code" && kind !== "new-password" && <div className="field"><label htmlFor="account-email">Email address</label>
      <input id="account-email" name="email" type="email" autoComplete="email" required maxLength={254} placeholder="you@example.com" aria-invalid={invalid || undefined} aria-describedby={invalid ? "account-error" : undefined} />
    </div>}
    {(kind === "sign-in" || kind === "sign-up" || kind === "new-password") && <PasswordField label={kind === "new-password" ? "New password" : "Password"} id="account-password" name="password" autoComplete={kind === "sign-in" ? "current-password" : "new-password"} minLength={kind === "sign-in" ? 1 : 8} placeholder={kind === "sign-in" ? undefined : "At least 8 characters"} pending={pending || !!group?.pending} />}
    {kind === "new-password" && <PasswordField label="Confirm new password" id="account-confirm-password" name="confirmPassword" autoComplete="new-password" minLength={8} pending={pending || !!group?.pending} />}
    {kind === "code" && <div className="field"><label htmlFor="account-code">Verification code</label>
      <input id="account-code" name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required maxLength={6} />
    </div>}
    <button type="submit" disabled={pending || group?.pending} className={compact ? "line-hover-link" : provider ? `button button-secondary ${s.providerButton}` : kind ? "button button-primary" : "button button-secondary"}>
      {provider && <ProviderIcon provider={provider} />}{logout && <Icon name="logout" />}<span>{pending ? logout ? "Signing out…" : "Continuing…" : label}</span>{provider ? <span aria-hidden="true" className={pending ? s.pendingIndicator : s.providerSpacer} /> : kind && <Icon name="arrow" />}
    </button>
  </form>;
}
