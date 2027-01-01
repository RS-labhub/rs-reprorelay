import { afterEach, describe, expect, it, vi } from "vitest";
import { AnchorBrowser } from "../../src/lib/integrations/anchor";
import { runWithAnchor } from "../../src/lib/factory/browser-runner";

const { connect } = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock("playwright", () => ({ chromium: { connectOverCDP: connect } }));
vi.mock("../../src/lib/integrations/network-policy", () => ({ checkPublicDns: vi.fn(), requestAllowed: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); vi.useRealTimers(); });
const created = () => Response.json({ data: { id: "session-fixture", cdp_url: "wss://connect.anchorbrowser.io/session-fixture" } });
const plan = { version: 1 as const, origin: "https://checkout.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }] };

describe("Anchor lifecycle without paid calls", () => {
  it("disposes a session created after cancellation without connecting or replaying creation", async () => {
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "true"); vi.stubEnv("ANCHORBROWSER_API_KEY", "test-only-key");
    const controller = new AbortController();
    let started!: () => void, createdLate!: (response: Response) => void;
    const creating = new Promise<void>(done => { started = done; });
    const http = vi.fn().mockImplementationOnce(() => { started(); return new Promise<Response>(done => { createdLate = done; }); }).mockResolvedValueOnce(new Response(null, { status: 204 }));
    const lifecycle = { creating: vi.fn(), created: vi.fn(), closed: vi.fn() };
    vi.stubGlobal("fetch", http);
    const work = runWithAnchor(plan, "artifacts/test", controller.signal, undefined, lifecycle);
    await creating; controller.abort(); await expect(work).rejects.toThrow("execution_failed");
    createdLate(created());
    await vi.waitFor(() => expect(lifecycle.closed).toHaveBeenCalledTimes(1));
    expect(lifecycle.created).toHaveBeenCalledExactlyOnceWith("session-fixture"); expect(connect).not.toHaveBeenCalled(); expect(http).toHaveBeenCalledTimes(2); expect(http.mock.calls[1][1].method).toBe("DELETE");
  });
  it("persists creation intent before spending and refuses a lost intent acknowledgement", async () => {
    const http = vi.fn();
    const lifecycle = { creating: vi.fn().mockRejectedValue(new Error("lost acknowledgement")), created: vi.fn(), closed: vi.fn() };
    await expect(new AnchorBrowser("test-only-key", http).createSession(plan.origin, undefined, { lifecycle })).rejects.toThrow();
    expect(http).not.toHaveBeenCalled(); expect(lifecycle.created).not.toHaveBeenCalled();
  });
  it("records the returned ID before exposing the CDP transport", async () => {
    const order: string[] = [];
    const lifecycle = { creating: vi.fn(async () => { order.push("intent"); }), created: vi.fn(async () => { order.push("known"); }), closed: vi.fn() };
    const http = vi.fn(async () => { order.push("POST"); return created(); });
    await new AnchorBrowser("test-only-key", http).createSession(plan.origin, undefined, { lifecycle });
    expect(order).toEqual(["intent", "POST", "known"]);
    expect(lifecycle.created).toHaveBeenCalledExactlyOnceWith("session-fixture");
    expect(lifecycle.closed).not.toHaveBeenCalled();
  });
  it("deletes the known session after a lost ID acknowledgement without returning it for execution", async () => {
    const http = vi.fn().mockResolvedValueOnce(created()).mockResolvedValueOnce(new Response(null, { status: 204 }));
    const lifecycle = { creating: vi.fn(), created: vi.fn().mockRejectedValue(new Error("lost acknowledgement")), closed: vi.fn() };
    await expect(new AnchorBrowser("test-only-key", http).createSession(plan.origin, undefined, { lifecycle })).rejects.toThrow("execution_failed");
    expect(http).toHaveBeenCalledTimes(2); expect(http.mock.calls[1][1].method).toBe("DELETE"); expect(lifecycle.closed).toHaveBeenCalledTimes(1);
  });
  it("retains unknown creation outcome after a lost provider response without retry or invented closure", async () => {
    const http = vi.fn().mockRejectedValue(new Error("lost provider response"));
    const lifecycle = { creating: vi.fn(), created: vi.fn(), closed: vi.fn() };
    await expect(new AnchorBrowser("test-only-key", http).createSession(plan.origin, undefined, { lifecycle })).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(1); expect(lifecycle.creating).toHaveBeenCalledTimes(1); expect(lifecycle.created).not.toHaveBeenCalled(); expect(lifecycle.closed).not.toHaveBeenCalled();
  });
  it("keeps closure uncertain when provider cleanup or its durable acknowledgement fails", async () => {
    for (const providerClosed of [true, false]) {
      const http = vi.fn().mockResolvedValueOnce(Response.json({ data: { id: "fixture", cdp_url: false } })).mockResolvedValueOnce(new Response(null, { status: providerClosed ? 204 : 500 }));
      const lifecycle = { creating: vi.fn(), created: vi.fn(), closed: vi.fn().mockRejectedValue(new Error("lost closure acknowledgement")) };
      await expect(new AnchorBrowser("test-only-key", http).createSession(plan.origin, undefined, { lifecycle })).rejects.toThrow("cleanup_failed");
      expect(http).toHaveBeenCalledTimes(2); expect(lifecycle.closed).toHaveBeenCalledTimes(providerClosed ? 1 : 0);
    }
  });
  it("records known-session closure after cancellation without replaying browser work", async () => {
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "true"); vi.stubEnv("ANCHORBROWSER_API_KEY", "test-only-key");
    const http = vi.fn().mockResolvedValueOnce(created()).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", http); connect.mockRejectedValue(new Error("interrupted"));
    const lifecycle = { creating: vi.fn(), created: vi.fn(), closed: vi.fn() };
    await expect(runWithAnchor(plan, "artifacts/test", undefined, undefined, lifecycle)).rejects.toThrow();
    expect(lifecycle.created).toHaveBeenCalledExactlyOnceWith("session-fixture"); expect(lifecycle.closed).toHaveBeenCalledTimes(1); expect(connect).toHaveBeenCalledTimes(1); expect(http).toHaveBeenCalledTimes(2);
  });
  it("sets a finite session timeout and does not retry a create failure", async () => {
    const http = vi.fn().mockResolvedValue(new Response("sensitive provider error", { status: 500 }));
    const anchor = new AnchorBrowser("test-only-key", http);
    await expect(anchor.createSession(plan.origin)).rejects.toThrow("execution_failed");
    expect(http).toHaveBeenCalledTimes(1);
    const body = JSON.parse(http.mock.calls[0][1].body);
    expect(body.session.timeout.max_duration).toBe(3);
    expect(body.session.recording.active).toBe(false);
  });
  it("handles an already-ended session", async () => {
    const anchor = new AnchorBrowser("test-only-key", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    await expect(anchor.endSession("fixture")).resolves.toBeUndefined();
  });
  it("enables provider recording only for the explicitly opted-in session", async () => {
    const http = vi.fn().mockImplementation(async () => created());
    const anchor = new AnchorBrowser("test-only-key", http);
    await anchor.createSession(plan.origin, undefined, { recording: true });
    await anchor.createSession(plan.origin);
    const recorded = JSON.parse(http.mock.calls[0][1].body);
    const ordinary = JSON.parse(http.mock.calls[1][1].body);
    expect(recorded.session.recording.active).toBe(true);
    expect(ordinary.session.recording.active).toBe(false);
    expect(recorded.session.timeout).toEqual({ max_duration: 3, idle_timeout: 1 });
    expect(recorded.session.domain_allowlist).toEqual(["checkout.reprorelay.dev"]);
    expect(http).toHaveBeenCalledTimes(2);
  });
  it("refuses spending without operator opt-in", async () => {
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "false");
    await expect(runWithAnchor(plan, "artifacts/test")).rejects.toThrow("disabled");
    expect(connect).not.toHaveBeenCalled();
  });
  it("does not create a paid session when the total execution signal is already aborted", async () => {
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "true");
    vi.stubEnv("ANCHORBROWSER_API_KEY", "test-only-key");
    const http = vi.fn();
    vi.stubGlobal("fetch", http);
    await expect(runWithAnchor(plan, "artifacts/test", AbortSignal.abort())).rejects.toThrow("execution_failed");
    expect(http).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });
  it("cleans up a known session when total cancellation interrupts an unfinished CDP connection", async () => {
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "true");
    vi.stubEnv("ANCHORBROWSER_API_KEY", "test-only-key");
    const controller = new AbortController();
    const http = vi.fn().mockResolvedValueOnce(created()).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", http);
    connect.mockImplementation(() => { controller.abort(); return new Promise(() => {}); });
    await expect(runWithAnchor(plan, "artifacts/test", controller.signal)).rejects.toThrow("execution_failed");
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls[1][1].method).toBe("DELETE");
  });
  it("bounds a hung vendor cleanup and reports cleanup failure rather than success", async () => {
    vi.useFakeTimers();
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "true");
    vi.stubEnv("ANCHORBROWSER_API_KEY", "test-only-key");
    const http = vi.fn().mockResolvedValueOnce(created()).mockImplementationOnce(() => new Promise(() => {}));
    vi.stubGlobal("fetch", http);
    connect.mockRejectedValue(new Error("sensitive CDP details"));
    const rejected = expect(runWithAnchor(plan, "artifacts/test")).rejects.toThrow("cleanup_failed");
    await vi.advanceTimersByTimeAsync(15_001);
    await rejected;
    expect(http).toHaveBeenCalledTimes(2);
  });
  it("ends the paid session even if CDP connection fails", async () => {
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "true");
    vi.stubEnv("ANCHORBROWSER_API_KEY", "test-only-key");
    const http = vi.fn().mockResolvedValueOnce(created()).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", http);
    connect.mockRejectedValue(new Error("sensitive connection details"));
    await expect(runWithAnchor(plan, "artifacts/test")).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls[1][1].method).toBe("DELETE");
  });
  it("surfaces cleanup failure instead of pretending the paid session ended", async () => {
    vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "true");
    vi.stubEnv("ANCHORBROWSER_API_KEY", "test-only-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(created()).mockResolvedValueOnce(new Response(null, { status: 500 })));
    connect.mockRejectedValue(new Error("CDP unavailable"));
    await expect(runWithAnchor(plan, "artifacts/test")).rejects.toThrow("cleanup_failed");
  });
  it("rejects untrusted CDP hosts and still ends the session", async () => {
    const http = vi.fn().mockResolvedValueOnce(Response.json({ data: { id: "fixture", cdp_url: "wss://evil.dev" } })).mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(new AnchorBrowser("test-only-key", http).createSession(plan.origin)).rejects.toThrow("execution_failed");
    expect(http.mock.calls[1][1].method).toBe("DELETE");
  });
  it("cleans up a known session ID even if the remaining response is malformed", async () => {
    const http = vi.fn().mockResolvedValueOnce(Response.json({ data: { id: "fixture", cdp_url: 42 } })).mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(new AnchorBrowser("test-only-key", http).createSession(plan.origin)).rejects.toThrow("execution_failed");
    expect(http.mock.calls[1][1].method).toBe("DELETE");
  });
});
