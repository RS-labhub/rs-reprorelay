import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkerBroker, type WorkerBackend, type WorkerSession } from "../../src/lib/factory/worker-broker";
import { handleWorkerBrowser, handleWorkerCli } from "../../src/lib/factory/worker-http";

const origin = "http://localhost:3000";
const env = { NODE_ENV: "production", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: origin };
const secret = "s".repeat(43);
const session: WorkerSession = { subject: "user_synthetic", sessionId: "sid_synthetic", accessToken: "never-export-this-fixture-token", expiresAt: Date.now() + 600_000 };
function request(path: string, body: unknown = {}, headers: Record<string, string> = {}, method = "POST") {
  return new Request(origin + path, { method, headers: { host: "localhost:3000", "content-type": "application/json", ...headers }, ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });
}

describe("local broker HTTP boundaries (mocked auth and backend)", () => {
  let backend: WorkerBackend;
  let broker: WorkerBroker;
  beforeEach(() => {
    backend = { teams: vi.fn().mockResolvedValue([{ id: "teamfixture", name: "Synthetic team", role: "owner" }]), claim: vi.fn().mockResolvedValue(null), complete: vi.fn(), fail: vi.fn() };
    broker = new WorkerBroker(backend);
  });
  const cli = (path: string, body = {}, headers: Record<string, string> = {}) => request("/api/worker/" + path, body, { authorization: `Bearer ${secret}`, ...headers });

  it("binds exact scope on CLI creation and rejects browser or claim attempts to replace it", async () => {
    const created = await handleWorkerCli(cli("pair", { runId: "runfixture" }), "pair", broker, env);
    expect(created.status).toBe(201);
    const pair = await created.json();
    expect(pair.runId).toBe("runfixture");
    const get = request(`/api/workspace/worker/pairing?requestId=${pair.requestId}`, {}, {}, "GET");
    expect(await (await handleWorkerBrowser(get, "pairing", broker, async () => session, env)).json()).toMatchObject({ runId: "runfixture" });
    const body = { requestId: pair.requestId, comparison: pair.comparison, teamId: "teamfixture" };
    expect((await handleWorkerBrowser(request("/api/workspace/worker/approve", { ...body, runId: "otherrun" }, { origin }), "approve", broker, async () => session, env)).status).toBe(400);
    expect((await handleWorkerBrowser(request("/api/workspace/worker/approve", body, { origin }), "approve", broker, async () => session, env)).status).toBe(200);
    const grant = broker.redeem(pair.requestId, secret);
    if (grant.status !== "approved") throw new Error("Synthetic approval failed");
    const headers = { authorization: `Bearer ${grant.capability}` };
    expect((await handleWorkerCli(cli("claim", { runId: "otherrun" }, headers), "claim", broker, { ...env, REPRORELAY_ENABLE_ANCHOR: "true" })).status).toBe(400);
    expect(backend.claim).not.toHaveBeenCalled();
    expect((await handleWorkerCli(cli("claim", {}, headers), "claim", broker, { ...env, REPRORELAY_ENABLE_ANCHOR: "true" })).status).toBe(200);
    expect(backend.claim).toHaveBeenCalledExactlyOnceWith(session.accessToken, "teamfixture", "runfixture");
  });

  it.each([
    {},
    { ...env, REPRORELAY_WORKER_ORIGIN: "https://public.reprorelay.dev" },
    { ...env, VERCEL: "1" },
    { ...env, AWS_LAMBDA_FUNCTION_NAME: "fixture" },
    { ...env, NODE_ENV: "development" },
    { ...env, WEB_CONCURRENCY: "2" },
  ])("fails closed for disabled, public, or hosted configuration", async (configuration) => {
    const response = await handleWorkerCli(cli("pair"), "pair", broker, configuration);
    expect(response.status).toBe(404);
    expect(backend.teams).not.toHaveBeenCalled();
  });
  it.each([
    { host: "evil.reprorelay.dev" },
    { "x-forwarded-host": "evil.reprorelay.dev" },
    { "x-forwarded-proto": "https" },
    { "x-forwarded-for": "203.0.113.12" },
    { forwarded: "host=evil.reprorelay.dev" },
    { origin: "https://evil.reprorelay.dev" },
    { origin },
    { "sec-fetch-site": "same-origin" },
    { cookie: "untrusted=fixture" },
  ] as Record<string, string>[])("rejects spoofed hosts and browser credentials on CLI endpoints", async (headers) => {
    const response = await handleWorkerCli(cli("pair", {}, headers), "pair", broker, env);
    expect(response.status).toBe(403);
  });
  it("rejects missing credentials, unknown operations, forged actor fields and oversized bodies", async () => {
    expect((await handleWorkerCli(request("/api/worker/pair"), "pair", broker, env)).status).toBe(401);
    expect((await handleWorkerCli(cli("arbitrary"), "arbitrary", broker, env)).status).toBe(400);
    expect((await handleWorkerCli(cli("pair", { subject: "forged", role: "owner" }), "pair", broker, env)).status).toBe(400);
    expect((await handleWorkerCli(cli("pair", { padding: "x".repeat(9000) }), "pair", broker, env)).status).toBe(400);
    expect((await handleWorkerCli(cli("claim", { teamId: "otherteam" }), "claim", broker, env)).status).toBe(400);
    expect((await handleWorkerCli(cli("complete", { runId: "otherrun", result: { assertions: [{ step: 0, passed: true }] } }), "complete", broker, env)).status).toBe(400);
  });
  it("never approves on GET and requires a real session for context", async () => {
    const pair = broker.create(secret);
    const get = request(`/api/workspace/worker/pairing?requestId=${pair.requestId}`, {}, {}, "GET");
    const response = await handleWorkerBrowser(get, "pairing", broker, async () => null, env);
    expect(response.status).toBe(401);
    expect((await handleWorkerBrowser(get, "approve", broker, async () => session, env)).status).toBe(400);
    expect(backend.claim).not.toHaveBeenCalled();
  });
  it("requires same-origin JSON browser approval and ignores supplied identities", async () => {
    const pair = broker.create(secret);
    const body = { requestId: pair.requestId, comparison: pair.comparison, teamId: "teamfixture" };
    const path = "/api/workspace/worker/approve";
    for (const headers of [{}, { origin: "https://evil.reprorelay.dev" }, { origin, "sec-fetch-site": "cross-site" }, { origin, "content-type": "text/plain" }] as Record<string, string>[]) {
      expect((await handleWorkerBrowser(request(path, body, headers), "approve", broker, async () => session, env)).status).toBe(403);
    }
    expect((await handleWorkerBrowser(request(path, { ...body, role: "owner", subject: "forged" }, { origin }), "approve", broker, async () => session, env)).status).toBe(400);
    expect((await handleWorkerBrowser(request(path, body, { origin }), "approve", broker, async () => null, env)).status).toBe(401);
  });
  it("returns only member-visible teams and redeems once without spending", async () => {
    const created = await handleWorkerCli(cli("pair"), "pair", broker, env);
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toContain("no-store");
    expect(created.headers.get("access-control-allow-origin")).toBeNull();
    const pair = await created.json();
    const context = await handleWorkerBrowser(request(`/api/workspace/worker/pairing?requestId=${pair.requestId}`, {}, {}, "GET"), "pairing", broker, async () => session, env);
    expect(await context.json()).toMatchObject({ teams: [{ id: "teamfixture", role: "owner" }] });
    const approved = await handleWorkerBrowser(request("/api/workspace/worker/approve", { requestId: pair.requestId, comparison: pair.comparison, teamId: "teamfixture" }, { origin }), "approve", broker, async () => session, env);
    expect(approved.status).toBe(200);
    const redeemed = await handleWorkerCli(cli("redeem", { requestId: pair.requestId }), "redeem", broker, env);
    const grant = await redeemed.json();
    expect(grant).toMatchObject({ status: "approved", teamId: "teamfixture" });
    expect(JSON.stringify(grant)).not.toContain(session.accessToken);
    expect(JSON.stringify(grant)).not.toContain(session.subject);
    expect((await handleWorkerCli(cli("redeem", { requestId: pair.requestId }), "redeem", broker, env)).status).toBe(410);
    expect(backend.claim).not.toHaveBeenCalled();
  });
  it("sanitizes untrusted authentication/provider errors", async () => {
    const pair = broker.create(secret);
    const response = await handleWorkerBrowser(request(`/api/workspace/worker/pairing?requestId=${pair.requestId}`, {}, {}, "GET"), "pairing", broker, async () => { throw new Error(session.accessToken); }, env);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(session.accessToken);
  });
  it("does not lease a run when server-side execution opt-in is disabled, even with an approved capability", async () => {
    const pair = broker.create(secret);
    await broker.approve(pair.requestId, pair.comparison, "teamfixture", session);
    const grant = broker.redeem(pair.requestId, secret);
    if (grant.status !== "approved") throw new Error("Synthetic approval failed");
    const headers = { authorization: `Bearer ${grant.capability}` };
    expect((await handleWorkerCli(cli("claim", {}, headers), "claim", broker, env)).status).toBe(404);
    expect(backend.claim).not.toHaveBeenCalled();
    expect((await handleWorkerCli(cli("claim", {}, headers), "claim", broker, { ...env, REPRORELAY_ENABLE_ANCHOR: "true" })).status).toBe(200);
    expect(backend.claim).toHaveBeenCalledTimes(1);
  });
});
