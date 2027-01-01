import { afterEach, describe, expect, it, vi } from "vitest";
import { handleSessionRecovery, type RecoveryOperations } from "../../src/lib/factory/session-recovery";
import { REPORT_BUDGET_MS } from "../../src/lib/domain/worker";

const env = { NODE_ENV: "production", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://localhost:3000", REPRORELAY_ENABLE_SESSION_CLEANUP: "true", REPRORELAY_ENABLE_ANCHOR: "false" };
const scope = { teamId: "teamfixture", runId: "runfixture" };
const session = { subject: "user_fixture", sessionId: "syntheticsession", accessToken: "synthetic-only-token", expiresAt: Date.now() + 600_000 };
const request = (body: unknown = { ...scope, cleanupReviewed: true }, extraHeaders = {}) => new Request("http://localhost:3000/api/workspace/recovery", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", ...extraHeaders }, body: JSON.stringify(body) });
const operations = (): RecoveryOperations => ({ reserve: vi.fn().mockResolvedValue({ sessionId: "synthetic-session", attempt: 1 }), end: vi.fn().mockResolvedValue(undefined), finish: vi.fn().mockResolvedValue(undefined) });
afterEach(() => vi.useRealTimers());

describe("explicit cleanup HTTP boundary without paid calls", () => {
  it("bounds an unfinished request body before reserving or deleting a session", async () => {
    vi.useFakeTimers(); const ops = operations(); const cancelled = vi.fn();
    const body = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"teamId":')); }, cancel: cancelled });
    const streamed = new Request("http://localhost:3000/api/workspace/recovery", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" }, body, duplex: "half" } as RequestInit);
    const work = handleSessionRecovery(streamed, async () => session, ops, env);
    await vi.advanceTimersByTimeAsync(5001);
    expect((await work).status).toBe(400); expect(ops.reserve).not.toHaveBeenCalled(); expect(ops.end).not.toHaveBeenCalled(); expect(cancelled).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("bounds lost finish acknowledgements without a second DELETE or contradictory write", async () => {
    vi.useFakeTimers(); const ops = operations(); let settle!: () => void;
    vi.mocked(ops.finish).mockImplementation(() => new Promise<void>(done => { settle = done; }));
    const work = handleSessionRecovery(request(), async () => session, ops, env);
    await vi.advanceTimersByTimeAsync(REPORT_BUDGET_MS + 1);
    expect((await work).status).toBe(409); settle(); await vi.advanceTimersByTimeAsync(0);
    expect(ops.end).toHaveBeenCalledTimes(1); expect(ops.finish).toHaveBeenCalledExactlyOnceWith(session, scope, 1, true); expect(vi.getTimerCount()).toBe(0);
  });
  it.each([{ sessionId: "fixture", attempt: 0 }, { sessionId: "fixture", attempt: 4 }, { sessionId: "fixture", attempt: 1.5 }, { sessionId: "", attempt: 1 }])("refuses malformed reservation %j without provider work", async invalid => {
    const ops = operations(); vi.mocked(ops.reserve).mockResolvedValue(invalid);
    expect((await handleSessionRecovery(request(), async () => session, ops, env)).status).toBe(400);
    expect(ops.end).not.toHaveBeenCalled(); expect(ops.finish).not.toHaveBeenCalled();
  });
  it("requires the cleanup gate, same origin, a signed-in user and explicit review", async () => {
    const ops = operations();
    const auth = vi.fn().mockResolvedValue(session);
    expect((await handleSessionRecovery(request(), auth, ops, { ...env, REPRORELAY_ENABLE_SESSION_CLEANUP: "false" })).status).toBe(404);
    expect(auth).not.toHaveBeenCalled();
    expect((await handleSessionRecovery(request(undefined, { origin: "https://foreign.invalid" }), auth, ops, env)).status).toBe(403);
    expect((await handleSessionRecovery(request(), async () => null, ops, env)).status).toBe(401);
    for (const input of [{ ...scope }, { ...scope, cleanupReviewed: false }, { ...scope, cleanupReviewed: true, sessionId: "injected" }]) expect((await handleSessionRecovery(request(input), auth, ops, env)).status).toBe(400);
    expect(ops.reserve).not.toHaveBeenCalled(); expect(ops.end).not.toHaveBeenCalled();
  });
  it("requires current backend authorization before deleting exactly the durable ID", async () => {
    const ops = operations();
    vi.mocked(ops.reserve).mockRejectedValueOnce(new Error("private provider detail"));
    const denied = await handleSessionRecovery(request(), async () => session, ops, env);
    expect(denied.status).toBe(502); expect(await denied.text()).not.toContain("private provider detail"); expect(ops.end).not.toHaveBeenCalled();
    const response = await handleSessionRecovery(request(), async () => session, ops, env);
    expect(await response.json()).toEqual({ ...scope, state: "closed" });
    expect(ops.end).toHaveBeenCalledExactlyOnceWith("synthetic-session");
    expect(ops.finish).toHaveBeenCalledExactlyOnceWith(session, scope, 1, true);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("retains uncertainty after a failed DELETE without replaying it", async () => {
    const ops = operations(); vi.mocked(ops.end).mockRejectedValue(new Error("private deletion detail"));
    const response = await handleSessionRecovery(request(), async () => session, ops, env);
    expect(response.status).toBe(409); expect(await response.json()).toEqual({ error: "RECONCILE_REQUIRED" });
    expect(ops.end).toHaveBeenCalledTimes(1); expect(ops.finish).toHaveBeenCalledExactlyOnceWith(session, scope, 1, false);
  });
  it("never deletes after a lost reservation acknowledgement", async () => {
    vi.useFakeTimers(); const ops = operations(); vi.mocked(ops.reserve).mockImplementation(() => new Promise(() => {}));
    const work = handleSessionRecovery(request(), async () => session, ops, env);
    await vi.advanceTimersByTimeAsync(REPORT_BUDGET_MS + 1);
    expect((await work).status).toBe(409); expect(ops.reserve).toHaveBeenCalledTimes(1); expect(ops.end).not.toHaveBeenCalled(); expect(ops.finish).not.toHaveBeenCalled();
  });
  it("bounds stalled deletion and ignores its late success", async () => {
    vi.useFakeTimers(); const ops = operations(); let resolve!: () => void;
    vi.mocked(ops.end).mockImplementation(() => new Promise<void>(done => { resolve = done; }));
    const work = handleSessionRecovery(request(), async () => session, ops, env);
    await vi.advanceTimersByTimeAsync(15_001);
    expect((await work).status).toBe(409); resolve(); await vi.advanceTimersByTimeAsync(0);
    expect(ops.finish).toHaveBeenCalledExactlyOnceWith(session, scope, 1, false); expect(ops.end).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("does not send a contradictory acknowledgement after a lost closure response", async () => {
    const ops = operations(); vi.mocked(ops.finish).mockRejectedValue(new Error("lost response"));
    expect((await handleSessionRecovery(request(), async () => session, ops, env)).status).toBe(409);
    expect(ops.reserve).toHaveBeenCalledTimes(1); expect(ops.end).toHaveBeenCalledTimes(1); expect(ops.finish).toHaveBeenCalledExactlyOnceWith(session, scope, 1, true);
  });
  it("rejects oversized bodies and malformed reservations without a DELETE", async () => {
    const ops = operations();
    expect((await handleSessionRecovery(request({ ...scope, cleanupReviewed: true, padding: "x".repeat(1100) }), async () => session, ops, env)).status).toBe(400);
    vi.mocked(ops.reserve).mockResolvedValue({ sessionId: "https://untrusted.invalid", attempt: 1 });
    expect((await handleSessionRecovery(request(), async () => session, ops, env)).status).toBe(400);
    expect(ops.end).not.toHaveBeenCalled();
  });
});
