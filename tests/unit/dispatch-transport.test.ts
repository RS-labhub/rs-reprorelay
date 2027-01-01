import { describe, expect, it, vi } from "vitest";
import { WorkerBroker, type WorkerBackend } from "../../src/lib/factory/worker-broker";
import { LocalWorkerClient } from "../../src/lib/factory/worker-client";
import { handleWorkerBrowser, handleWorkerCli } from "../../src/lib/factory/worker-http";

const origin = "http://127.0.0.1:3000";
const env = { NODE_ENV: "production", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_ENABLE_ANCHOR: "true", REPRORELAY_WORKER_ORIGIN: origin };
const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="panel"]', expected: "Open" }] };
const session = { subject: "user_synthetic", sessionId: "synthetic", accessToken: "synthetic-server-only-token", expiresAt: Date.now() + 600_000 };

function fixture(options: { changedPolicy?: boolean; disabled?: boolean; malformedAckFor?: string } = {}) {
  const backend: WorkerBackend = { teams: vi.fn().mockResolvedValue([{ id: "teamfixture", name: "Synthetic", role: "developer" }]), claim: vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ id: "runfixture", plan, leaseUntil: Date.now() + 300_000 }), complete: vi.fn().mockResolvedValue(undefined), fail: vi.fn().mockResolvedValue(undefined), dispatch: { register: vi.fn().mockResolvedValue("workerfixture"), heartbeat: vi.fn().mockResolvedValue(undefined), progress: vi.fn().mockResolvedValue(undefined), stop: vi.fn().mockResolvedValue(undefined) } };
  const broker = new WorkerBroker(backend);
  let pair: ReturnType<typeof broker.create>;
  let approved = false;
  const calls: string[] = [];
  const http = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const action = url.pathname.split("/").at(-1)!;
    calls.push(action);
    const headers = new Headers(init?.headers); headers.set("host", url.host);
    if (action === "redeem" && !approved) { await broker.approve(pair.requestId, pair.comparison, "teamfixture", session); approved = true; }
    const response = await handleWorkerCli(new Request(url, { ...init, headers }), action, broker, { ...env, REPRORELAY_ENABLE_ANCHOR: options.disabled ? "false" : "true" });
    if (action === "pair") {
      pair = await response.clone().json();
      if (options.changedPolicy) return Response.json({ ...pair, dispatch: { maxRuns: 3 } }, { status: 201 });
    }
    if (action === options.malformedAckFor && response.ok) return Response.json({ unexpected: true });
    return response;
  });
  return { backend, broker, calls, client: new LocalWorkerClient(origin, http) };
}

describe("dispatch CLI and HTTP scope without network", () => {
  it("pairs, registers, polls, reports and revokes only its server-bound allowance", async () => {
    const { client, backend, calls } = fixture();
    const notice = vi.fn();
    expect(await client.pair(notice, undefined, undefined, { maxRuns: 1 })).toMatchObject({ teamId: "teamfixture", dispatch: { maxRuns: 1 } });
    expect(notice).toHaveBeenCalledWith(expect.objectContaining({ dispatch: { maxRuns: 1 } }));
    await client.startDispatch();
    expect(await client.claim()).toBeNull();
    await client.heartbeat();
    expect(await client.claim()).toMatchObject({ id: "runfixture" });
    for (const stage of ["validating", "executing", "cleanup", "recording"] as const) await client.progress(stage);
    await client.complete({ assertions: [{ step: 0, passed: false }] });
    await client.revoke();
    expect(calls).toEqual(["pair", "redeem", "dispatch", "claim", "heartbeat", "claim", "progress", "progress", "progress", "progress", "complete", "stop", "revoke"]);
    expect(backend.claim).toHaveBeenLastCalledWith(session.accessToken, "teamfixture", undefined, "workerfixture");
    expect(backend.dispatch!.stop).toHaveBeenCalledExactlyOnceWith(session.accessToken, "workerfixture");
  });
  it("rejects a changed allowance before redemption or registration", async () => {
    const { client, calls, backend } = fixture({ changedPolicy: true });
    await expect(client.pair(vi.fn(), undefined, undefined, { maxRuns: 1 })).rejects.toThrow("INVALID_REQUEST");
    expect(calls).not.toContain("redeem");
    expect(backend.dispatch!.register).not.toHaveBeenCalled();
  });
  it("requires the server execution gate for dispatch registration", async () => {
    const { client, backend } = fixture({ disabled: true });
    await client.pair(vi.fn(), undefined, undefined, { maxRuns: 1 });
    await expect(client.startDispatch()).rejects.toThrow("DISABLED");
    expect(backend.dispatch!.register).not.toHaveBeenCalled();
  });
  it("does not accept browser-supplied dispatch overrides", async () => {
    const { broker, backend } = fixture();
    const pair = broker.create("p".repeat(43), undefined, { maxRuns: 1 });
    const response = await handleWorkerBrowser(new Request(`${origin}/api/workspace/worker/approve`, { method: "POST", headers: { host: "127.0.0.1:3000", origin, "Content-Type": "application/json" }, body: JSON.stringify({ requestId: pair.requestId, comparison: pair.comparison, teamId: "teamfixture", dispatch: { maxRuns: 5 } }) }), "approve", broker, async () => session, env);
    expect(response.status).toBe(400);
    expect(backend.teams).not.toHaveBeenCalled();
  });
  it.each(["dispatch", "heartbeat", "progress", "complete"])("requires a valid %s acknowledgment before continuing", async action => {
    const { client } = fixture({ malformedAckFor: action });
    await client.pair(vi.fn(), undefined, undefined, { maxRuns: 1 });
    if (action === "dispatch") { await expect(client.startDispatch()).rejects.toThrow("RECONCILE_REQUIRED"); return; }
    await client.startDispatch();
    if (action === "heartbeat") { await expect(client.heartbeat()).rejects.toThrow("RECONCILE_REQUIRED"); return; }
    await client.claim(); await client.claim();
    if (action === "progress") await expect(client.progress("validating")).rejects.toThrow("RECONCILE_REQUIRED");
    else await expect(client.complete({ assertions: [{ step: 0, passed: true }] })).rejects.toThrow("RECONCILE_REQUIRED");
  });
});
