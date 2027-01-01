import { publicOrigin, safePath } from "../domain/plan";
import { CAPTURE_CONNECTION_TIMEOUT_MS, CAPTURE_HEARTBEAT_MS, CAPTURE_LIFETIME_MS, captureStateSchema, type CaptureCommand, type CaptureState } from "./protocol";

/** Untrusted target messages are observations, never authorization or executable commands. */
export class CaptureConnection {
  private readonly sessionId = crypto.randomUUID();
  private readonly startedAt = Date.now();
  private readonly origin: string;
  private readonly path: string;
  private lastMessageAt = Date.now();
  private sequence = -1;
  private ready = false;
  private disposed = false;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly popup: Window, origin: string, path: string, private readonly onState: (state: CaptureState) => void, private readonly onFailure: (reason: "connection" | "expired") => void) {
    this.origin = publicOrigin(origin);
    this.path = safePath(path);
    this.timer = setInterval(() => {
      if (Date.now() - this.startedAt >= CAPTURE_LIFETIME_MS) return this.fail("expired");
      if (this.popup.closed || Date.now() - this.lastMessageAt >= CAPTURE_CONNECTION_TIMEOUT_MS) return this.fail("connection");
      this.send(this.ready ? "heartbeat" : "hello");
    }, CAPTURE_HEARTBEAT_MS);
    window.addEventListener("message", this.receive);
    this.send("hello");
  }

  private receive = (event: MessageEvent<unknown>): void => {
    if (this.disposed || event.source !== this.popup || event.origin !== this.origin) return;
    const parsed = captureStateSchema.safeParse(event.data);
    if (!parsed.success || parsed.data.sessionId !== this.sessionId || parsed.data.sequence <= this.sequence) return;
    this.sequence = parsed.data.sequence;
    this.lastMessageAt = Date.now();
    this.ready = true;
    this.onState(parsed.data);
    if (["stopped", "interrupted", "discarded"].includes(parsed.data.status)) this.dispose();
  };

  send(kind: CaptureCommand): void {
    if (this.disposed) return;
    try { this.popup.postMessage({ protocol: "reprorelay_capture", version: 1, sessionId: this.sessionId, kind, path: this.path }, this.origin); }
    catch { this.fail("connection"); }
  }

  private fail(reason: "connection" | "expired"): void {
    if (this.disposed) return;
    this.dispose();
    this.onFailure(reason);
  }

  dispose(): void {
    if (this.disposed) return;
    // Best effort disposal is supplemented by the target's independent heartbeat deadline.
    try { this.popup.postMessage({ protocol: "reprorelay_capture", version: 1, sessionId: this.sessionId, kind: "discard", path: this.path }, this.origin); } catch {}
    this.disposed = true;
    clearInterval(this.timer);
    window.removeEventListener("message", this.receive);
  }
}
