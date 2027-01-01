import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalWorkerClient } from "../../src/lib/factory/worker-client";
import { executeWorkerOnce } from "../../src/lib/factory/worker-once";
import { REPORT_BUDGET_MS } from "../../src/lib/domain/worker";

const origin = "http://localhost:3000";
const pair = { requestId: "p".repeat(22), comparison: "AAAA-BBBB", expiresAt: Date.now() + 120_000 };
const grant = { status: "approved", capability: "c".repeat(43), teamId: "teamfixture", expiresAt: Date.now() + 500_000 };

afterEach(() => vi.restoreAllMocks());

describe("local worker CLI credential transport", () => {
  it.each([
    { pairScope: "otherrun", grantScope: "runfixture" },
    { pairScope: undefined, grantScope: "runfixture" },
    { pairScope: "runfixture", grantScope: "otherrun" },
    { pairScope: "runfixture", grantScope: undefined },
  ])("refuses scope drift while pairing an exact run: %j", async ({ pairScope, grantScope }) => {
    const http = vi.fn().mockResolvedValueOnce(Response.json({ ...pair, runId: pairScope })).mockResolvedValueOnce(Response.json({ ...grant, runId: grantScope })).mockResolvedValue(Response.json({ ok: true }));
    await expect(new LocalWorkerClient(origin, http).pair(() => {}, undefined, "runfixture")).rejects.toThrow("INVALID_REQUEST");
    expect(http.mock.calls.some(([url]) => new URL(url).pathname === "/api/worker/claim")).toBe(false);
  });
  it("sends exact scope only at pairing and rejects a different claimed run without executing it", async () => {
    const plan = { version: 1, origin: "https://synthetic.reprorelay.dev", path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="status"]', expected: "Ready" }] };
    const http = vi.fn().mockResolvedValueOnce(Response.json({ ...pair, runId: "runfixture" })).mockResolvedValueOnce(Response.json({ ...grant, runId: "runfixture" })).mockResolvedValueOnce(Response.json({ run: { id: "otherrun", plan, leaseUntil: Date.now() + 300_000 } }));
    const client = new LocalWorkerClient(origin, http);
    expect(await client.pair(() => {}, undefined, "runfixture")).toMatchObject({ runId: "runfixture" });
    expect(JSON.parse(http.mock.calls[0][1].body)).toEqual({ runId: "runfixture" });
    const validate = vi.fn();
    const execute = vi.fn();
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(validate).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(JSON.parse(http.mock.calls[2][1].body)).toEqual({});
    expect(http).toHaveBeenCalledTimes(3);
  });
  it("rejects invalid exact scope before any HTTP call", async () => {
    const http = vi.fn();
    await expect(new LocalWorkerClient(origin, http).pair(() => {}, undefined, "../other")).rejects.toThrow("INVALID_REQUEST");
    expect(http).not.toHaveBeenCalled();
  });
  it("rejects remote origins before any HTTP call", () => {
    const http = vi.fn();
    expect(() => new LocalWorkerClient("https://evil.reprorelay.dev", http)).toThrow("DISABLED");
    expect(http).not.toHaveBeenCalled();
  });
  it("holds proofs/capabilities in memory and only emits non-authorizing pairing details", async () => {
    const http = vi.fn().mockResolvedValueOnce(Response.json(pair)).mockResolvedValueOnce(Response.json(grant)).mockResolvedValueOnce(Response.json({ run: null }));
    const shown = vi.fn();
    const client = new LocalWorkerClient(origin, http);
    expect(await client.pair(shown)).toEqual({ teamId: "teamfixture", expiresAt: grant.expiresAt });
    expect(JSON.stringify(shown.mock.calls)).not.toContain(grant.capability);
    expect(shown.mock.calls[0][0].approvalUrl).toBe(`${origin}/app?workerRequestId=${pair.requestId}`);
    expect(JSON.stringify(client)).not.toContain(grant.capability);
    expect(await client.claim()).toBeNull();
    for (const [url, options] of http.mock.calls) {
      expect(new URL(url).origin).toBe(origin);
      expect(url).not.toContain(grant.capability);
      expect(options.redirect).toBe("error");
      expect(options.credentials).toBe("omit");
      expect(options.headers.Authorization).toMatch(/^Bearer [A-Za-z0-9_-]{43}$/);
    }
  });
  it("does not retry a lost redemption response, and only attempts cancellation", async () => {
    const http = vi.fn().mockResolvedValueOnce(Response.json(pair)).mockRejectedValueOnce(new Error("sensitive network info")).mockResolvedValueOnce(Response.json({ ok: true }));
    const client = new LocalWorkerClient(origin, http);
    await expect(client.pair(() => {})).rejects.toThrow("RECONCILE_REQUIRED");
    expect(http.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/api/worker/pair", "/api/worker/redeem", "/api/worker/cancel"]);
  });
  it("refuses to accept or forward a provider token-shaped capability", async () => {
    const http = vi.fn().mockResolvedValueOnce(Response.json(pair)).mockResolvedValueOnce(Response.json({ ...grant, capability: "eyJ.sensitive.token" })).mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(new LocalWorkerClient(origin, http).pair(() => {})).rejects.toThrow("INVALID_REQUEST");
    expect(http).toHaveBeenCalledTimes(3);
  });
  it("never returns arbitrary provider bodies to CLI output", async () => {
    const http = vi.fn().mockResolvedValue(new Response("sensitive provider details", { status: 502 }));
    await expect(new LocalWorkerClient(origin, http).pair(() => {})).rejects.toThrow("BACKEND_UNAVAILABLE");
    expect(http).toHaveBeenCalledTimes(1);
  });

  it("passes the report deadline to a stalled claim and does not retry its aborted request", async () => {
    const timeout = new AbortController();
    const deadline = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    let started!: () => void;
    const requestStarted = new Promise<void>(done => { started = done; });
    const http = vi.fn().mockResolvedValueOnce(Response.json(pair)).mockResolvedValueOnce(Response.json(grant))
      .mockImplementationOnce((_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
        options.signal!.addEventListener("abort", () => reject(new Error("synthetic private transport details")), { once: true });
        started();
      }));
    const client = new LocalWorkerClient(origin, http);
    await client.pair(() => {});
    const rejected = expect(client.claim()).rejects.toThrow(/^RECONCILE_REQUIRED$/);
    await requestStarted;
    timeout.abort();
    await rejected;
    expect(deadline).toHaveBeenCalledWith(REPORT_BUDGET_MS + 2000);
    expect(http.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/api/worker/pair", "/api/worker/redeem", "/api/worker/claim"]);
  });

  it("cancels an oversized claim response stream without retrying or forwarding its contents", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(65_537)); }, cancel });
    const http = vi.fn().mockResolvedValueOnce(Response.json(pair)).mockResolvedValueOnce(Response.json(grant)).mockResolvedValueOnce(new Response(stream));
    const client = new LocalWorkerClient(origin, http);
    await client.pair(() => {});
    await expect(client.claim()).rejects.toThrow(/^INVALID_REQUEST$/);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(http).toHaveBeenCalledTimes(3);
  });

  it("treats a malformed successful claim as uncertain without issuing another claim", async () => {
    const http = vi.fn().mockResolvedValueOnce(Response.json(pair)).mockResolvedValueOnce(Response.json(grant)).mockResolvedValueOnce(Response.json({ run: { id: "runfixture" } }));
    const client = new LocalWorkerClient(origin, http);
    await client.pair(() => {});
    await expect(client.claim()).rejects.toThrow("RECONCILE_REQUIRED");
    expect(http).toHaveBeenCalledTimes(3);
  });

  it.each(["complete", "fail"] as const)("does not retry a lost %s HTTP response", async (action) => {
    const http = vi.fn().mockResolvedValueOnce(Response.json(pair)).mockResolvedValueOnce(Response.json(grant)).mockRejectedValueOnce(new Error("synthetic private transport details"));
    const client = new LocalWorkerClient(origin, http);
    await client.pair(() => {});
    const operation = action === "complete" ? client.complete({ assertions: [{ step: 0, passed: true }] }) : client.fail("cleanup_failed");
    await expect(operation).rejects.toThrow(/^RECONCILE_REQUIRED$/);
    expect(http.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(["/api/worker/pair", "/api/worker/redeem", `/api/worker/${action}`]);
  });
});
