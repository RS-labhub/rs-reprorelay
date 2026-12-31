"use client";

import { useEffect, useState, type ReactNode } from "react";

type Failure = "expired" | "changed" | "unavailable";
const messages: Record<Failure, string> = {
  expired: "Your session ended. Sign in again to continue.",
  changed: "The signed-in account changed in another tab. Reload to continue with the current account.",
  unavailable: "Your session could not be checked. Private content is hidden. Check your connection, then reload.",
};

export function AccountSessionGuard({ sessionId, children }: { sessionId: string; children: ReactNode }) {
  const [failure, setFailure] = useState<Failure>();
  useEffect(() => {
    let stopped = false;
    let pending = false;
    let lastChecked = 0;
    let controller: AbortController | undefined;
    const check = async () => {
      if (stopped || pending || document.visibilityState !== "visible" || Date.now() - lastChecked < 15_000) return;
      lastChecked = Date.now();
      pending = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 8_000);
      let reason: Failure | undefined;
      try {
        const response = await fetch("/account/session", { cache: "no-store", credentials: "same-origin", redirect: "error", signal: controller.signal, headers: { Accept: "application/json" } });
        if (response.status === 401) reason = "expired";
        else if (!response.ok) reason = "unavailable";
        else {
          const result: unknown = await response.json();
          if (!result || typeof result !== "object" || !("sessionId" in result) || typeof result.sessionId !== "string" || !result.sessionId) reason = "unavailable";
          else if (result.sessionId !== sessionId) reason = "changed";
        }
      } catch {
        reason = "unavailable";
      } finally {
        window.clearTimeout(timeout);
        pending = false;
      }
      if (!stopped && reason) {
        stopped = true;
        setFailure(reason);
      }
    };
    void check();
    const interval = window.setInterval(() => { void check(); }, 60_000);
    const visible = () => { void check(); };
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      stopped = true;
      controller?.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [sessionId]);

  if (failure) return <main className="workspace-main" id="workspace-main">
    <section className="workspace-message" role="alert">
      <h1>{failure === "expired" ? "Sign in again" : "Check your session"}</h1>
      <p>{messages[failure]}</p>
      {failure === "expired" ? <a className="button button-primary" href="/sign-in?error=expired">Sign in again</a> : <button className="button button-primary" type="button" onClick={() => window.location.reload()}>Reload page</button>}
    </section>
  </main>;
  return children;
}
