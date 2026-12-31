"use client";

import { useEffect } from "react";

// A sibling tab can ask us to hide private content. Only the server can restore access.
export function SessionBoundary() {
  useEffect(() => {
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("reprorelay-account") : null;
    const submitting = (event: SubmitEvent) => {
      if (event.target instanceof HTMLFormElement && event.target.getAttribute("action") === "/sign-out") channel?.postMessage("signing-out");
    };
    document.addEventListener("submit", submitting, true);
    if (channel) channel.onmessage = event => {
      if (event.data !== "signing-out") return;
      document.body.hidden = true;
      window.location.replace("/");
    };
    const hide = (event: PageTransitionEvent) => {
      if (event.persisted) document.body.hidden = true;
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      channel?.close();
      document.removeEventListener("submit", submitting, true);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  return null;
}
