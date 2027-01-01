import { afterEach, describe, expect, it, vi } from "vitest";
import { CaptureConnection } from "../../src/lib/capture/connection";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function setup() {
  vi.useFakeTimers();
  const host = new EventTarget();
  vi.stubGlobal("window", host);
  const popup = { closed: false, postMessage: vi.fn() };
  const onState = vi.fn();
  const onFailure = vi.fn();
  const connection = new CaptureConnection(popup as unknown as Window, "https://fixture.reprorelay.dev", "/navigation", onState, onFailure);
  const sessionId: string = popup.postMessage.mock.calls[0][0].sessionId;
  const snapshot = { protocol: "reprorelay_capture", version: 1, kind: "state", sessionId, status: "awaiting_consent", clicks: [], warning: false, sequence: 1 };
  function send(data: unknown = snapshot, origin = "https://fixture.reprorelay.dev", source: unknown = popup) {
    const event = new Event("message");
    Object.defineProperties(event, { data: { value: data }, origin: { value: origin }, source: { value: source } });
    host.dispatchEvent(event);
  }
  return { popup, connection, onState, onFailure, snapshot, send };
}
describe("target window capture connection", () => {
  it("binds every accepted observation to exact origin, source, session, shape and increasing sequence", () => {
    const s = setup();
    s.send(s.snapshot, "https://other.reprorelay.dev");
    s.send(s.snapshot, undefined, {});
    s.send({ ...s.snapshot, sessionId: crypto.randomUUID() });
    s.send({ ...s.snapshot, token: "synthetic" });
    s.send({ ...s.snapshot, status: "execute" });
    expect(s.onState).not.toHaveBeenCalled();
    s.send();
    s.send();
    s.send({ ...s.snapshot, sequence: 0 });
    expect(s.onState).toHaveBeenCalledExactlyOnceWith(s.snapshot);
    s.connection.dispose();
  });
  it("ignores unsolicited data after stop or disposal", () => {
    const s = setup();
    s.send({ ...s.snapshot, status: "stopped" });
    s.send({ ...s.snapshot, sequence: 2, status: "recording" });
    vi.advanceTimersByTime(60000);
    expect(s.onState).toHaveBeenCalledTimes(1);
    expect(s.onFailure).not.toHaveBeenCalled();
    expect(s.popup.postMessage.mock.calls.at(-1)?.[0].kind).toBe("discard");
  });
  it("uses bounded hello/heartbeat messages and expires an unresponsive target", () => {
    const s = setup();
    vi.advanceTimersByTime(2000);
    expect(s.popup.postMessage.mock.calls.map((call) => call[0].kind)).toEqual(["hello", "hello", "hello"]);
    s.send();
    vi.advanceTimersByTime(1000);
    expect(s.popup.postMessage.mock.calls.at(-1)?.[0].kind).toBe("heartbeat");
    vi.advanceTimersByTime(5000);
    expect(s.onFailure).toHaveBeenCalledExactlyOnceWith("connection");
    expect(s.popup.postMessage.mock.calls.every((call) => call[1] === "https://fixture.reprorelay.dev")).toBe(true);
  });
  it("treats target closure as an interruption and never retries opening a window", () => {
    const s = setup();
    s.popup.closed = true;
    vi.advanceTimersByTime(1000);
    expect(s.onFailure).toHaveBeenCalledExactlyOnceWith("connection");
  });
  it("expires after ten minutes even while authenticated messages keep arriving", () => {
    const s = setup();
    for (let sequence = 1; sequence < 600; sequence++) {
      s.send({ ...s.snapshot, sequence });
      vi.advanceTimersByTime(1000);
    }
    s.send({ ...s.snapshot, sequence: 600 });
    vi.advanceTimersByTime(1000);
    expect(s.onFailure).toHaveBeenCalledExactlyOnceWith("expired");
  });
});
