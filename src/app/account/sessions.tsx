"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { accountSessionsSchema, type AccountSession } from "@/lib/domain/account-sessions";
import { ConfirmSettingsChange } from "@/components/workspace/settings-feedback";
import { OtpInput } from "@/components/ui/otp-input";
import { useModalDialog } from "@/components/ui/use-modal-dialog";

const sentSchema = z.object({ state: z.literal("verification"), sessionId: z.string(), requestId: z.string().min(1), expiresAt: z.number().int().positive() });
const completeSchema = z.object({ state: z.literal("complete"), sessionId: z.string() });
const genericProblem = "Your session request could not be confirmed. Reload to check your sessions before trying again.";

function deviceName(session: AccountSession): string {
  const agent = session.userAgent ?? "";
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "";
  const system = /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Windows/.test(agent) ? "Windows" : /Macintosh/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  return browser && system ? `${browser} on ${system}` : browser || system || "Unknown device";
}

function SessionVerificationDialog({ code, onCodeChange, pending, cancelling, problem, onVerify, onCancel }: {
  code: string;
  onCodeChange: (code: string) => void;
  pending: boolean;
  cancelling: boolean;
  problem?: string;
  onVerify: () => void;
  onCancel: () => void;
}) {
  const dialog = useModalDialog({ pending, onCancel });
  useEffect(() => {
    if (problem && !pending) dialog.ref.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [problem, pending, dialog.ref]);
  return <dialog {...dialog} className="settings-dialog session-verification-dialog" aria-labelledby="session-verification-title" aria-describedby="session-verification-description" aria-busy={pending}>
    <h2 id="session-verification-title">Verify your email</h2>
    <p id="session-verification-description" className="supporting">Enter the code sent to your email.</p>
    <form onSubmit={event => { event.preventDefault(); if (!pending) onVerify(); }}>
      <label className="sr-only" htmlFor="session-verification-code">Email verification code</label>
      <OtpInput id="session-verification-code" name="code" autoFocus value={code} disabled={pending} onValueChange={onCodeChange} aria-invalid={Boolean(problem)} aria-describedby={problem ? "session-verification-error" : "session-verification-description"} />
      {problem && <p id="session-verification-error" className="session-verification-error" role="alert">{problem}</p>}
      <div className="session-verification-actions">
        <button type="submit" className="button button-primary" disabled={pending || !/^\d{6}$/.test(code)}>{pending && !cancelling ? "Verifying…" : "Verify"}</button>
        <button type="button" className="session-verification-cancel" disabled={pending} onClick={onCancel}>{cancelling ? "Cancelling…" : "Cancel"}</button>
      </div>
      <p role="status" className="sr-only">{pending ? cancelling ? "Cancelling verification." : "Verifying your code." : ""}</p>
    </form>
  </dialog>;
}

export function AccountSessions() {
  const [data, setData] = useState<z.infer<typeof accountSessionsSchema>>();
  const [selection, setSelection] = useState<{ target: string; label: string }>();
  const [challenge, setChallenge] = useState<z.infer<typeof sentSchema>>();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [problem, setProblem] = useState<{ message: string; blocked: boolean }>();
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const active = useRef(false);
  const busy = useRef(false);
  const operation = useRef<AbortController | null>(null);

  useEffect(() => {
    active.current = true;
    let disposed = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    void (async () => {
      try {
        const response = await fetch("/account/sessions", { credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal });
        if (!response.ok) throw new Error();
        const result = accountSessionsSchema.parse(await response.json());
        if (!disposed && !controller.signal.aborted) setData(result);
      } catch {
        if (!disposed) setProblem({ message: genericProblem, blocked: true });
      } finally { window.clearTimeout(timeout); }
    })();
    return () => { disposed = true; active.current = false; controller.abort(); operation.current?.abort(); };
  }, [reload]);

  useEffect(() => {
    if (!challenge || pending) return;
    const timeout = window.setTimeout(() => {
      setChallenge(undefined); setCode(""); setSelection(undefined);
      setProblem({ message: "Your verification code expired. Choose a session to request a new code.", blocked: false });
    }, Math.max(0, challenge.expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [challenge, pending]);

  function select(target: string, label: string) {
    if (busy.current || problem?.blocked) return;
    setSelection({ target, label }); setChallenge(undefined); setCode(""); setProblem(undefined); setStatus("");
  }

  async function submit() {
    if (busy.current || !data || !selection || problem?.blocked || (challenge && !/^\d{6}$/.test(code))) return;
    if (challenge && challenge.expiresAt <= Date.now()) return;
    busy.current = true; setPending(true); setProblem(undefined);
    const controller = new AbortController();
    operation.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 22_000);
    const fields: Record<string, string> = challenge ? { action: "confirm", requestId: challenge.requestId, code } : { action: "send", target: selection.target };
    try {
      const response = await fetch("/account/sessions", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
        headers: { "Content-Type": "application/x-www-form-urlencoded", "x-account-session": data.sessionId }, body: new URLSearchParams(fields),
      });
      const result: unknown = await response.json();
      if (!active.current || controller.signal.aborted) return;
      if (!response.ok) {
        const retryable = response.status === 400 && z.object({ retryable: z.literal(true) }).safeParse(result).success;
        setCode("");
        if (retryable) { setProblem({ message: "That code is incorrect. Check the email and try again.", blocked: false }); return; }
        throw new Error();
      }
      const parsed = challenge ? completeSchema.parse(result) : sentSchema.parse(result);
      if (parsed.sessionId !== data.sessionId) throw new Error();
      setCode("");
      if (parsed.state === "verification") {
        if (parsed.expiresAt <= Date.now() || parsed.expiresAt > Date.now() + 600_000) throw new Error();
        setChallenge(parsed);
      } else {
        setSelection(undefined); setChallenge(undefined); setData(undefined);
        setStatus("Other sessions signed out. This device is still signed in.");
        setReload(value => value + 1);
      }
    } catch {
      if (active.current) { setCode(""); setChallenge(undefined); setSelection(undefined); setData(undefined); setProblem({ message: genericProblem, blocked: true }); }
    } finally {
      window.clearTimeout(timeout); busy.current = false;
      if (active.current) setPending(false);
    }
  }

  async function cancel() {
    if (busy.current) return;
    if (challenge && data) {
      busy.current = true; setPending(true); setCancelling(true);
      const controller = new AbortController();
      operation.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8_000);
      try {
        const response = await fetch("/account/sessions", {
          method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
          headers: { "Content-Type": "application/x-www-form-urlencoded", "x-account-session": data.sessionId },
          body: new URLSearchParams({ action: "cancel", requestId: challenge.requestId }),
        });
        if (!response.ok) throw new Error();
        const result = z.object({ state: z.literal("cancelled"), sessionId: z.string() }).parse(await response.json());
        if (result.sessionId !== data.sessionId) throw new Error();
      } catch {
        if (active.current) { setData(undefined); setProblem({ message: genericProblem, blocked: true }); }
        return;
      } finally {
        window.clearTimeout(timeout); busy.current = false;
        if (active.current) { setSelection(undefined); setChallenge(undefined); setCode(""); setPending(false); setCancelling(false); }
      }
      if (!active.current) return;
    }
    setSelection(undefined); setChallenge(undefined); setCode(""); setProblem(undefined);
  }

  const disabled = pending || Boolean(problem?.blocked);
  return <div className="account-sessions">
    <p className="supporting">Manage the devices signed in to your account.</p>
    {status && <p role="status">{status}</p>}
    {problem && !selection && <div role="alert"><p>{problem.message}</p>{problem.blocked && <button type="button" className="button button-secondary" onClick={() => window.location.reload()}>Reload sessions</button>}</div>}
    {!data && !problem?.blocked && <p role="status">Loading sessions…</p>}
    {data && <>
      <ul className="settings-list" aria-label="Active devices">{data.sessions.map(session => <li key={session.id} className="settings-row">
        <div className="settings-row-content"><h3>{deviceName(session)} {session.isCurrent && <span className="role-badge">This device</span>}</h3><p className="supporting">{session.currentLocation ? `${session.currentLocation.cityName}, ${session.currentLocation.countryISOCode}` : "Location unavailable"}</p>{session.lastActivityAt && <p className="supporting">Last active <time dateTime={session.lastActivityAt}>{new Date(session.lastActivityAt).toLocaleString()}</time></p>}</div>
        {!session.isCurrent && <button type="button" className="button button-secondary" disabled={disabled} onClick={() => select(session.id, deviceName(session))}>Sign out</button>}
      </li>)}</ul>
      {data.sessions.length > 1 && <div className="settings-row"><div className="settings-row-content"><h3>Sign out of all other devices</h3><p className="supporting">Remove access from all devices except this one.</p></div><button type="button" className="button button-secondary" disabled={disabled} onClick={() => select("others", "all other devices")}>Sign out</button></div>}
    </>}
    {selection && (challenge ? <SessionVerificationDialog code={code} onCodeChange={setCode} pending={pending} cancelling={cancelling} problem={problem?.message} onVerify={() => { void submit(); }} onCancel={() => { void cancel(); }} /> : <ConfirmSettingsChange title={selection.target === "others" ? "Sign out of all other devices?" : "Sign out of device?"} confirmLabel="Send verification code" pendingLabel="Sending code…" pending={pending} intent="primary" onConfirm={() => { void submit(); }} onCancel={() => { void cancel(); }}>
      <p>Sign out of {selection.label}. This device stays signed in.</p>
      <p>We&apos;ll email you a code to confirm.</p>
      {problem && <p role="alert">{problem.message}</p>}
    </ConfirmSettingsChange>)}
  </div>;
}
