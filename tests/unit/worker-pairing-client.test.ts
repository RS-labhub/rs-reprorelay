import { describe, expect, it, vi } from "vitest";
import { approvePairing, readPairing, revokePairing } from "../../src/lib/ui/worker-pairing-client";

const requestId = "p".repeat(22);
const context = { requestId, comparison: "AAAA-BBBB", expiresAt: Date.now() + 120_000, state: "pending", teams: [{ id: "teamfixture", name: "Synthetic team", role: "developer" }], teamId: null, accessExpiresAt: null, executionEnabled: false };

describe("browser pairing transport, mocked same-origin HTTP", () => {
  it("loads only bounded non-secret context and never approves on read", async () => {
    const http = vi.fn().mockResolvedValue(Response.json(context));
    expect(await readPairing(requestId, http)).toEqual(context);
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0]).toMatchObject([`/api/workspace/worker/pairing?requestId=${requestId}`, { method: "GET", credentials: "same-origin", redirect: "error", cache: "no-store" }]);
  });
  it("retains immutable exact-run metadata for browser review without authorizing a claim", async () => {
    const http = vi.fn().mockResolvedValue(Response.json({ ...context, runId: "runfixture" }));
    expect(await readPairing(requestId, http)).toMatchObject({ runId: "runfixture" });
    expect(http).toHaveBeenCalledTimes(1);
    await expect(readPairing(requestId, vi.fn().mockResolvedValue(Response.json({ ...context, runId: "../other" })))).rejects.toThrow("BACKEND_UNAVAILABLE");
  });
  it.each(["", "../../approve", "s".repeat(43)])("rejects malformed request IDs without sending them", async (id) => {
    const http = vi.fn();
    await expect(readPairing(id, http)).rejects.toThrow("INVALID_REQUEST");
    expect(http).not.toHaveBeenCalled();
  });
  it.each([{ ...context, requestId: "q".repeat(22) }, { ...context, capability: "not-browser-data" }, { ...context, state: "redeemed" }, { ...context, expiresAt: 9_000_000_000_000_000 }, { ...context, teams: [{ ...context.teams[0], role: "invented" }] }])("fails closed for malformed or mismatched responses", async (value) => {
    await expect(readPairing(requestId, vi.fn().mockResolvedValue(Response.json(value)))).rejects.toThrow("BACKEND_UNAVAILABLE");
  });
  it("sends only the fixed approval fields and requires explicit revocation", async () => {
    const http = vi.fn().mockImplementation(async () => Response.json({ ok: true }));
    await approvePairing({ requestId, comparison: context.comparison, teamId: "teamfixture" }, http);
    await revokePairing(requestId, http);
    expect(http.mock.calls.map(([path]) => path)).toEqual(["/api/workspace/worker/approve", "/api/workspace/worker/revoke"]);
    expect(JSON.parse(http.mock.calls[0][1].body)).toEqual({ requestId, comparison: "AAAA-BBBB", teamId: "teamfixture" });
    expect(JSON.parse(http.mock.calls[1][1].body)).toEqual({ requestId });
  });
  it("never replays an uncertain mutation or exposes arbitrary provider bodies", async () => {
    const http = vi.fn().mockRejectedValue(new Error("sensitive provider body"));
    await expect(approvePairing({ requestId, comparison: context.comparison, teamId: "teamfixture" }, http)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(http).toHaveBeenCalledTimes(1);
    await expect(readPairing(requestId, vi.fn().mockResolvedValue(new Response("sensitive provider body", { status: 502 })))).rejects.toThrow("BACKEND_UNAVAILABLE");
  });
  it("bounds response bytes and treats malformed successful writes as uncertain", async () => {
    await expect(readPairing(requestId, vi.fn().mockResolvedValue(new Response("x".repeat(65_537))))).rejects.toThrow("BACKEND_UNAVAILABLE");
    await expect(revokePairing(requestId, vi.fn().mockResolvedValue(Response.json({ ok: true, token: "unexpected" })))).rejects.toThrow("RECONCILE_REQUIRED");
  });
});
