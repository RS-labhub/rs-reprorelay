import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkerBroker, type WorkerBackend } from "../../src/lib/factory/worker-broker";
import { handleWorkerCli } from "../../src/lib/factory/worker-http";
import { REPORT_BUDGET_MS } from "../../src/lib/domain/worker";
import { LocalWorkerClient } from "../../src/lib/factory/worker-client";

const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="status"]', expected: "Ready" }] };
async function setup() {
  const backend: WorkerBackend = { teams: vi.fn().mockResolvedValue([{ id: "teamfixture", name: "Fixture", role: "developer" }]), claim: vi.fn().mockResolvedValue({ id: "runfixture", plan, leaseUntil: Date.now() + 300_000 }), complete: vi.fn(), fail: vi.fn(), session: vi.fn() };
  const broker = new WorkerBroker(backend);
  const proof = "p".repeat(43);
  const pair = broker.create(proof);
  await broker.approve(pair.requestId, pair.comparison, "teamfixture", { subject: "user_fixture", sessionId: "fixtureauth", accessToken: "synthetic-only-token", expiresAt: Date.now() + 600_000 });
  const grant = broker.redeem(pair.requestId, proof);
  if (grant.status !== "approved") throw new Error("Missing fixture grant");
  return { backend, broker, capability: grant.capability };
}
afterEach(() => vi.useRealTimers());
describe("run-bound worker session observations", () => {
  it.each([{}, { ok: false }, { ok: true, unexpected: "metadata" }])("rejects an uncertain lifecycle acknowledgement %j without retry", async acknowledgement => {
    const http = vi.fn().mockResolvedValueOnce(Response.json({ requestId: "p".repeat(22), comparison: "AAAA-BBBB", expiresAt: Date.now() + 120_000 }))
      .mockResolvedValueOnce(Response.json({ status: "approved", capability: "c".repeat(43), teamId: "teamfixture", expiresAt: Date.now() + 500_000 }))
      .mockResolvedValueOnce(Response.json(acknowledgement));
    const client = new LocalWorkerClient("http://localhost:3000", http); await client.pair(() => {});
    await expect(client.session({ phase: "creating" })).rejects.toThrow("RECONCILE_REQUIRED");
    expect(http).toHaveBeenCalledTimes(3);
  });
  it("requires a bound claim and observes each lifecycle transition once", async () => {
    const { backend, broker, capability } = await setup();
    await expect(broker.session(capability, { phase: "creating" })).rejects.toThrow("INVALID_STATE");
    await broker.claim(capability); await broker.session(capability, { phase: "creating" });
    await expect(broker.session(capability, { phase: "creating" })).rejects.toThrow("INVALID_STATE");
    await broker.session(capability, { phase: "created", sessionId: "fixture-session" });
    await expect(broker.complete(capability, { assertions: [{ step: 0, passed: true }] })).rejects.toThrow("RECONCILE_REQUIRED");
    await broker.session(capability, { phase: "closed" });
    await broker.complete(capability, { assertions: [{ step: 0, passed: true }] });
    expect(backend.session).toHaveBeenNthCalledWith(2, "synthetic-only-token", "runfixture", { phase: "created", sessionId: "fixture-session" }, undefined);
    expect(backend.complete).toHaveBeenCalledTimes(1);
  });
  it("bounds ambiguous writes, rejects overlap and permits only cleanup observations afterward", async () => {
    vi.useFakeTimers(); const { backend, broker, capability } = await setup();
    await broker.claim(capability); vi.mocked(backend.session!).mockImplementationOnce(() => new Promise(() => {}));
    const pending = expect(broker.session(capability, { phase: "creating" })).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(broker.session(capability, { phase: "creating" })).rejects.toThrow("INVALID_STATE");
    await vi.advanceTimersByTimeAsync(REPORT_BUDGET_MS); await pending;
    await expect(broker.session(capability, { phase: "creating" })).rejects.toThrow("INVALID_STATE");
    await expect(broker.session(capability, { phase: "created", sessionId: "fixture-session" })).rejects.toThrow("INVALID_STATE");
    expect(backend.session).toHaveBeenCalledTimes(1); expect(backend.claim).toHaveBeenCalledTimes(1); expect(backend.complete).not.toHaveBeenCalled();
  });
  it("accepts no client-selected run, identity, function name or provider URL through HTTP", async () => {
    const { backend, broker, capability } = await setup(); await broker.claim(capability);
    const env = { NODE_ENV: "production", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://localhost:3000" };
    for (const body of [{ update: { phase: "creating" }, runId: "foreign" }, { update: { phase: "created", sessionId: "https://foreign.invalid" } }, { update: { phase: "creating", subject: "owner" } }]) {
      const request = new Request("http://localhost:3000/api/worker/session", { method: "POST", headers: { host: "localhost:3000", authorization: `Bearer ${capability}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      expect((await handleWorkerCli(request, "session", broker, env)).status).toBe(400);
    }
    expect(backend.session).not.toHaveBeenCalled();
  });
});
