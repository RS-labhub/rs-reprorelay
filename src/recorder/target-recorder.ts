import type { CaptureState } from "../lib/capture/protocol";
import { CAPTURE_CONNECTION_TIMEOUT_MS, CAPTURE_LIFETIME_MS, parseCaptureCommand, supportedCapturePath } from "../lib/capture/wire";

(() => {
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement) || window.top !== window || !window.opener) return;
  const configured = script.dataset.workspaceOrigin;
  if (!configured) return;
  let workspaceOrigin: string;
  try {
    const url = new URL(configured);
    if (url.origin !== configured || url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) return;
    workspaceOrigin = url.origin;
  } catch { return; }
  const workspace = window.opener as Window;
  let sessionId: string | undefined;
  let startPath = "";
  let startedAt = 0;
  let heartbeatAt = 0;
  let sequence = 0;
  let status: CaptureState["status"] = "awaiting_consent";
  let clicks: CaptureState["clicks"] = [];
  let warning = false;
  let reason: CaptureState["reason"];
  let panel: HTMLDivElement | undefined;
  let stateLabel: HTMLParagraphElement | undefined;
  let consent: HTMLInputElement | undefined;
  let start: HTMLButtonElement | undefined;
  let pause: HTMLButtonElement | undefined;
  let stop: HTMLButtonElement | undefined;
  let watchdog: ReturnType<typeof setInterval> | undefined;

  function publish() {
    if (!sessionId) return;
    workspace.postMessage({
      protocol: "reprorelay_capture", version: 1, kind: "state", sessionId,
      sequence: sequence++, status, clicks, warning, ...(reason ? { reason } : {}),
    }, workspaceOrigin);
    if (stateLabel) stateLabel.textContent = status === "recording" ? "Recording supported clicks" : status === "paused" ? "Paused, clicks are not collected" : status === "stopped" ? "Stopped. Return to your report to review." : status === "awaiting_consent" ? "Not recording. Review and consent below." : "Capture ended. Unsaved steps were discarded.";
    if (start) start.hidden = status !== "awaiting_consent";
    if (consent) consent.disabled = status !== "awaiting_consent";
    if (pause) { pause.hidden = !["recording", "paused"].includes(status); pause.textContent = status === "paused" ? "Resume recording" : "Pause recording"; }
    if (stop) stop.hidden = !["recording", "paused"].includes(status);
  }
  function clearObservation() {
    document.removeEventListener("click", observe, true);
    window.removeEventListener("pagehide", navigated);
    if (watchdog) clearInterval(watchdog);
  }
  function end(next: CaptureState["status"], cause?: CaptureState["reason"]) {
    clearObservation();
    status = next; reason = cause;
    if (next !== "stopped") clicks = [];
    publish();
    clicks = [];
    window.removeEventListener("message", receive);
  }
  function supportedLocation(): boolean {
    return !location.search && !location.hash && supportedCapturePath(location.pathname);
  }
  function navigated() { end("interrupted", "navigation"); }
  function observe(event: MouseEvent) {
    if (status !== "recording" || !event.isTrusted || !(event.target instanceof Element)) return;
    if (!supportedLocation()) return end("interrupted", "unsupported");
    const element = event.target;
    if (panel?.contains(element) || element.closest("input,textarea,select,option,label,[contenteditable],[data-reprorelay-private]")) return;
    const hook = element.closest("[data-testid]")?.getAttribute("data-testid");
    if (!hook || !/^[a-zA-Z0-9_-]{1,64}$/.test(hook) || hook.trim() !== hook) { warning = true; publish(); return; }
    clicks.push({ kind: "click", selector: '[data-testid="' + hook + '"]' });
    if (clicks.length >= 11) end("stopped", "limit");
    else publish();
  }
  function showConsent() {
    panel = document.createElement("div");
    panel.setAttribute("data-reprorelay-private", "");
    panel.style.cssText = "position:fixed;bottom:16px;right:16px;width:min(360px,calc(100vw - 32px));z-index:2147483647";
    const root = panel.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = ":host{color-scheme:light}section{box-sizing:border-box;background:#fff;color:#27272a;border:1px solid #a1a1aa;border-radius:12px;padding:16px;font:15px/1.5 system-ui,sans-serif;box-shadow:0 8px 24px rgba(26,36,52,0.12)}h2{font-size:18px;margin:0 0 8px}p{margin:8px 0;overflow-wrap:anywhere}label{display:flex;gap:8px;align-items:start;margin:12px 0}input{margin-top:5px}button{min-height:44px;padding:8px 12px;margin:8px 8px 0 0;background:#fff;border:1px solid #a1a1aa;border-radius:8px;color:#27272a;font:inherit;cursor:pointer}button:focus-visible,input:focus-visible{outline:2px solid #27272a;outline-offset:2px}button:disabled{cursor:default;color:#62626b}button.primary{background:#000;color:#fff}button[hidden]{display:none}";
    const section = document.createElement("section");
    section.setAttribute("role", "region"); section.setAttribute("aria-label", "R's ReproRelay recorder");
    const heading = document.createElement("h2"); heading.textContent = "R's ReproRelay";
    const explanation = document.createElement("p"); explanation.textContent = "Only supported click selectors are collected in this tab. No typed values, page text, images or video. Review and save privately in your report.";
    stateLabel = document.createElement("p"); stateLabel.setAttribute("role", "status");
    const label = document.createElement("label");
    consent = document.createElement("input"); consent.type = "checkbox";
    const consentText = document.createElement("span"); consentText.textContent = "I consent to collecting supported clicks on this approved test page for up to ten minutes.";
    label.append(consent, consentText);
    start = document.createElement("button"); start.type = "button"; start.className = "primary"; start.textContent = "Start recording"; start.disabled = true;
    consent.addEventListener("change", () => { if (start) start.disabled = !consent?.checked; });
    start.addEventListener("click", () => { if (!consent?.checked || status !== "awaiting_consent") return; status = "recording"; publish(); });
    pause = document.createElement("button"); pause.type = "button";
    pause.addEventListener("click", () => { if (!["recording", "paused"].includes(status)) return; status = status === "recording" ? "paused" : "recording"; publish(); });
    stop = document.createElement("button"); stop.type = "button"; stop.textContent = "Stop recording";
    stop.addEventListener("click", () => { if (["recording", "paused"].includes(status)) end("stopped"); });
    const discard = document.createElement("button"); discard.type = "button"; discard.textContent = "Discard capture"; discard.addEventListener("click", () => { end("discarded"); panel?.remove(); });
    section.append(heading, explanation, stateLabel, label, start, pause, stop, discard);
    root.append(style, section); document.body.append(panel);
  }
  function receive(event: MessageEvent<unknown>) {
    if (event.source !== workspace || event.origin !== workspaceOrigin) return;
    const command = parseCaptureCommand(event.data);
    if (!command) return;
    if (!sessionId) {
      if (command.kind !== "hello" || command.path !== location.pathname || !supportedLocation()) return;
      sessionId = command.sessionId; startPath = command.path; startedAt = Date.now(); heartbeatAt = startedAt;
      showConsent();
      document.addEventListener("click", observe, true); window.addEventListener("pagehide", navigated);
      watchdog = setInterval(() => {
        if (Date.now() - startedAt >= CAPTURE_LIFETIME_MS) return end("interrupted", "expired");
        if (workspace.closed || Date.now() - heartbeatAt >= CAPTURE_CONNECTION_TIMEOUT_MS) return end("interrupted", "connection");
        if (!supportedLocation()) end("interrupted", "unsupported");
      }, 1000);
    }
    if (command.sessionId !== sessionId || command.path !== startPath) return;
    heartbeatAt = Date.now();
    if (command.kind === "discard") return end("discarded");
    if (command.kind === "pause" && status === "recording") status = "paused";
    if (command.kind === "resume" && status === "paused") status = "recording";
    if (command.kind === "stop" && ["recording", "paused"].includes(status)) return end("stopped");
    publish();
  }
  window.addEventListener("message", receive);
})();
