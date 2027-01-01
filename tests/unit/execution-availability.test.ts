import { describe, expect, it, vi } from "vitest";
import { handleExecutionAvailability } from "../../src/lib/factory/execution-availability";
import { readExecutionAvailability } from "../../src/lib/ui/execution-availability";

const env = { NODE_ENV: "production", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://localhost:3000", REPRORELAY_ENABLE_ANCHOR: "false" };
const scope = { teamId: "teamfixture", runId: "runfixture" };
const session = { subject: "synthetic", sessionId: "syntheticsession", accessToken: "synthetic-token", expiresAt: Date.now() + 600_000 };
const request = (query = "teamId=teamfixture&runId=runfixture", headers = {}) => new Request(`http://localhost:3000/api/workspace/execution?${query}`, { headers: { host: "localhost:3000", ...headers } });

describe("read-only execution availability", () => {
  it("does not authorize or expose scope while the broker is disabled", async () => {
    const auth = vi.fn(); const authorize = vi.fn();
    const response = await handleExecutionAvailability(request(), auth, authorize, { ...env, REPRORELAY_ENABLE_WORKER_BROKER: "false" });
    expect(response.status).toBe(404); expect(auth).not.toHaveBeenCalled(); expect(authorize).not.toHaveBeenCalled();
  });
  it("requires an authenticated session and current scoped backend authorization", async () => {
    const authorize = vi.fn();
    expect((await handleExecutionAvailability(request(), async () => null, authorize, env)).status).toBe(401);
    expect(authorize).not.toHaveBeenCalled();
    authorize.mockRejectedValue(new Error("private provider payload"));
    const denied = await handleExecutionAvailability(request(), async () => session, authorize, env);
    expect(denied.status).toBe(502); expect(await denied.text()).not.toContain("private provider payload");
  });
  it.each(["teamId=teamfixture&runId=runfixture&runId=other", "teamId=teamfixture", "teamId=teamfixture&runId=bad;command", "teamId=teamfixture&runId=runfixture&execute=true"])("rejects malformed scope without backend access", async query => {
    const authorize = vi.fn();
    expect((await handleExecutionAvailability(request(query), async () => session, authorize, env)).status).toBe(400);
    expect(authorize).not.toHaveBeenCalled();
  });
  it("reports only operator gates and unknown worker presence after authorization", async () => {
    const authorize = vi.fn().mockResolvedValue(undefined);
    for (const enabled of [false, true]) {
      const response = await handleExecutionAvailability(request(), async () => session, authorize, { ...env, REPRORELAY_ENABLE_ANCHOR: String(enabled) });
      expect(await response.json()).toEqual({ ...scope, gate: enabled ? "enabled" : "disabled", worker: "unconfirmed" });
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(authorize).toHaveBeenCalledWith(session, scope);
  });
  it("refuses cross-origin browser reads", async () => {
    const authorize = vi.fn();
    expect((await handleExecutionAvailability(request(undefined, { origin: "https://foreign.example" }), async () => session, authorize, env)).status).toBe(403);
    expect(authorize).not.toHaveBeenCalled();
  });
  it("validates bounded same-origin responses and never retries a read", async () => {
    const http = vi.fn().mockResolvedValue(Response.json({ ...scope, gate: "enabled", worker: "unconfirmed" }));
    expect(await readExecutionAvailability(scope, http)).toEqual({ ...scope, gate: "enabled", worker: "unconfirmed" });
    expect(http.mock.calls[0][0]).toBe("/api/workspace/execution?teamId=teamfixture&runId=runfixture");
    expect(http.mock.calls[0][1]).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error" });
    for (const value of [{ ...scope, runId: "foreign", gate: "enabled", worker: "unconfirmed" }, { ...scope, gate: "enabled", worker: "ready" }, { ...scope, gate: "enabled", worker: "unconfirmed", capability: "unexpected" }]) {
      await expect(readExecutionAvailability(scope, vi.fn().mockResolvedValue(Response.json(value)))).rejects.toThrow("BACKEND_UNAVAILABLE");
    }
    const failed = vi.fn().mockRejectedValue(new Error("private response"));
    await expect(readExecutionAvailability(scope, failed)).rejects.toThrow("BACKEND_UNAVAILABLE"); expect(failed).toHaveBeenCalledTimes(1);
    await expect(readExecutionAvailability(scope, vi.fn().mockResolvedValue(new Response("x".repeat(4097))))).rejects.toThrow("BACKEND_UNAVAILABLE");
  });
});
