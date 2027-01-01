import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkerBroker, type WorkerBackend, type WorkerSession } from "../../src/lib/factory/worker-broker";
import { MIN_WORKER_LIFETIME_MS, PAIRING_TTL_MS, REPORT_BUDGET_MS } from "../../src/lib/domain/worker";

// Synthetic, server-derived session and backend fixtures, not live WorkOS users.
const secret = "a".repeat(43);
const otherSecret = "b".repeat(43);
const plan = { version: 1 as const, origin: "https://checkout.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }] };

afterEach(() => vi.useRealTimers());

describe("local worker broker security boundary (mocked backend)", () => {
  let now: number;
  let backend: WorkerBackend;
  let broker: WorkerBroker;
  let session: WorkerSession;
  beforeEach(() => {
    now = Date.now();
    backend = {
      teams: vi.fn().mockResolvedValue([{ id: "teamfixture", name: "Synthetic team", role: "developer" }]),
      claim: vi.fn().mockImplementation(async () => ({ id: "runfixture", plan, leaseUntil: now + 300_000 })),
      complete: vi.fn().mockResolvedValue(undefined),
      fail: vi.fn().mockResolvedValue(undefined),
    };
    broker = new WorkerBroker(backend, () => now);
    session = { subject: "user_fixture", sessionId: "session_fixture", accessToken: "synthetic-server-only-token", expiresAt: now + 600_000 };
  });
  async function approved(runId?: string) {
    const pair = broker.create(secret, runId);
    await broker.approve(pair.requestId, pair.comparison, "teamfixture", session);
    const grant = broker.redeem(pair.requestId, secret);
    if (grant.status !== "approved") throw new Error("Fixture did not approve");
    return { pair, grant };
  }

  it("binds exact run scope through context, redemption and the single backend claim", async () => {
    const { pair, grant } = await approved("runfixture");
    expect(pair).toMatchObject({ runId: "runfixture" });
    expect(await broker.context(pair.requestId, session)).toMatchObject({ runId: "runfixture" });
    expect(grant).toMatchObject({ runId: "runfixture" });
    expect((await broker.claim(grant.capability))?.id).toBe("runfixture");
    expect(backend.claim).toHaveBeenCalledExactlyOnceWith(session.accessToken, "teamfixture", "runfixture");
  });
  it("keeps a mismatched exact-run claim uncertain and never reports its outcome", async () => {
    const { grant } = await approved("requestedrun");
    await expect(broker.claim(grant.capability)).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    await expect(broker.complete(grant.capability, { assertions: [{ step: 0, passed: true }] })).rejects.toThrow("INVALID_STATE");
    expect(backend.claim).toHaveBeenCalledTimes(1);
    expect(backend.complete).not.toHaveBeenCalled();
    expect(backend.fail).not.toHaveBeenCalled();
  });
  it("closes an unavailable exact-run handoff without falling back to the team queue", async () => {
    const { grant } = await approved("requestedrun");
    vi.mocked(backend.claim).mockResolvedValue(null);
    expect(await broker.claim(grant.capability)).toBeNull();
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.claim).toHaveBeenCalledExactlyOnceWith(session.accessToken, "teamfixture", "requestedrun");
  });
  it.each(["", "../other", "with space", "r".repeat(65)])("rejects invalid exact-run scope before creating a pairing: %s", (runId) => {
    expect(() => broker.create(secret, runId)).toThrow("INVALID_REQUEST");
    expect(backend.claim).not.toHaveBeenCalled();
  });

  it("does not let a public request ID or a wrong secret redeem a pairing", () => {
    const pair = broker.create(secret);
    expect(() => broker.redeem(pair.requestId, otherSecret)).toThrow("INVALID_CREDENTIAL");
    expect(() => broker.redeem(pair.requestId, pair.requestId)).toThrow("INVALID_CREDENTIAL");
    expect(broker.redeem(pair.requestId, secret)).toEqual({ status: "pending" });
    expect(backend.claim).not.toHaveBeenCalled();
  });
  it.each(["viewer", "outsider"])("refuses %s approval without trusting a supplied team", async (role) => {
    vi.mocked(backend.teams).mockResolvedValue(role === "viewer" ? [{ id: "teamfixture", name: "Synthetic team", role: "viewer" }] : []);
    const pair = broker.create(secret);
    await expect(broker.approve(pair.requestId, pair.comparison, "teamfixture", session)).rejects.toThrow("FORBIDDEN");
    expect(broker.redeem(pair.requestId, secret)).toEqual({ status: "pending" });
  });
  it("refuses approval of a different team even for a member elsewhere", async () => {
    const pair = broker.create(secret);
    await expect(broker.approve(pair.requestId, pair.comparison, "otherteam", session)).rejects.toThrow("FORBIDDEN");
  });
  it("requires the comparison phrase and adequate validated token lifetime", async () => {
    const pair = broker.create(secret);
    await expect(broker.approve(pair.requestId, "wrong", "teamfixture", session)).rejects.toThrow("INVALID_REQUEST");
    await expect(broker.approve(pair.requestId, pair.comparison, "teamfixture", { ...session, expiresAt: now + MIN_WORKER_LIFETIME_MS })).rejects.toThrow("REAUTH_REQUIRED");
  });
  it("expires pending requests and bounds creation rate and state", () => {
    const pair = broker.create(secret);
    now += PAIRING_TTL_MS;
    expect(() => broker.redeem(pair.requestId, secret)).toThrow("PAIRING_UNAVAILABLE");
    for (let i = 0; i < 10; i++) broker.create(secret);
    expect(() => broker.create(secret)).toThrow("RATE_LIMITED");
  });
  it("redeems once and never serializes the WorkOS token or original proof", async () => {
    const { pair, grant } = await approved();
    const output = JSON.stringify({ pair, grant, context: await broker.context(pair.requestId, session), broker });
    expect(output).not.toContain(session.accessToken);
    expect(output).not.toContain(secret);
    expect(output).not.toContain(session.subject);
    expect(() => broker.redeem(pair.requestId, secret)).toThrow("PAIRING_UNAVAILABLE");
    expect(backend.claim).not.toHaveBeenCalled();
  });
  it("does not share approved pairing context with another authenticated session", async () => {
    const { pair } = await approved();
    await expect(broker.context(pair.requestId, { ...session, sessionId: "other_session" })).rejects.toThrow("FORBIDDEN");
  });
  it("returns only non-secret grant scope and a fixed access deadline without extending it on redemption", async () => {
    session.expiresAt = now + 3_600_000;
    const pair = broker.create(secret);
    expect(await broker.context(pair.requestId, session)).toMatchObject({ teamId: null, accessExpiresAt: null });
    await broker.approve(pair.requestId, pair.comparison, "teamfixture", session);
    const context = await broker.context(pair.requestId, session);
    expect(context).toMatchObject({ teamId: "teamfixture", accessExpiresAt: now + 600_000 });
    now += 30_000;
    const grant = broker.redeem(pair.requestId, secret);
    expect(grant.status === "approved" && grant.expiresAt).toBe(context.accessExpiresAt);
    const serialized = JSON.stringify(await broker.context(pair.requestId, session));
    expect(serialized).not.toContain(session.accessToken);
    if (grant.status === "approved") expect(serialized).not.toContain(grant.capability);
    expect(backend.claim).not.toHaveBeenCalled();
  });
  it("only the approving session can revoke browser access, including after redemption", async () => {
    const { pair, grant } = await approved();
    expect(() => broker.revokeForSession(pair.requestId, "other_session")).toThrow("FORBIDDEN");
    broker.revokeForSession(pair.requestId, session.sessionId);
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.claim).not.toHaveBeenCalled();
  });
  it("invalidates requests and capabilities on local sign-out or restart", async () => {
    const { pair, grant } = await approved();
    broker.revokeSession(session.sessionId);
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_CREDENTIAL");
    expect(() => broker.redeem(pair.requestId, secret)).toThrow("PAIRING_UNAVAILABLE");
    await expect(new WorkerBroker(backend, () => now).claim(grant.capability)).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.claim).not.toHaveBeenCalled();
  });
  it("does not resurrect a pairing revoked while membership lookup was in flight", async () => {
    let resolve!: (teams: Awaited<ReturnType<WorkerBackend["teams"]>>) => void;
    vi.mocked(backend.teams).mockReturnValue(new Promise((done) => { resolve = done; }));
    const pair = broker.create(secret);
    const approval = broker.approve(pair.requestId, pair.comparison, "teamfixture", session);
    broker.revokeSession(session.sessionId);
    resolve([{ id: "teamfixture", name: "Synthetic team", role: "developer" }]);
    await expect(approval).rejects.toThrow("PAIRING_UNAVAILABLE");
    expect(() => broker.redeem(pair.requestId, secret)).toThrow("PAIRING_UNAVAILABLE");
  });
  it("rejects a stale authenticated approval that reaches the broker just after local sign-out", async () => {
    const pair = broker.create(secret);
    broker.revokeSession(session.sessionId);
    await expect(broker.approve(pair.requestId, pair.comparison, "teamfixture", session)).rejects.toThrow("FORBIDDEN");
    expect(backend.teams).not.toHaveBeenCalled();
    expect(broker.redeem(pair.requestId, secret)).toEqual({ status: "pending" });
  });
  it("fails closed instead of evicting live revocation tombstones when their bounded store fills", () => {
    for (let i = 0; i < 257; i++) broker.revokeSession(`synthetic_session_${i}`);
    expect(() => broker.create(secret)).toThrow("RATE_LIMITED");
    now += PAIRING_TTL_MS + 600_001;
    expect(broker.create(secret).requestId).toHaveLength(22);
  });
  it("does not claim after expiry or with insufficient remaining execution time", async () => {
    const { grant } = await approved();
    now = grant.expiresAt - MIN_WORKER_LIFETIME_MS + 1;
    await expect(broker.claim(grant.capability)).rejects.toThrow("REAUTH_REQUIRED");
    expect(backend.claim).not.toHaveBeenCalled();
    now = grant.expiresAt;
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_CREDENTIAL");
  });
  it("reserves the one claim attempt before awaiting the backend", async () => {
    const { grant } = await approved();
    let resolve!: (run: Awaited<ReturnType<WorkerBackend["claim"]>>) => void;
    vi.mocked(backend.claim).mockReturnValue(new Promise((done) => { resolve = done; }));
    const first = broker.claim(grant.capability);
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    resolve({ id: "runfixture", plan, leaseUntil: now + 300_000 });
    expect((await first)?.id).toBe("runfixture");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    expect(backend.claim).toHaveBeenCalledTimes(1);
  });
  it("closes an empty-queue capability without polling another run", async () => {
    const { grant } = await approved();
    vi.mocked(backend.claim).mockResolvedValue(null);
    expect(await broker.claim(grant.capability)).toBeNull();
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.claim).toHaveBeenCalledTimes(1);
  });
  it("closes an ambiguous claim without retrying or starting a browser", async () => {
    const { grant } = await approved();
    vi.mocked(backend.claim).mockRejectedValue(new Error("sensitive provider response"));
    await expect(broker.claim(grant.capability)).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    expect(backend.claim).toHaveBeenCalledTimes(1);
    expect(backend.complete).not.toHaveBeenCalled();
  });
  it("does not return a claimed plan if the session was revoked during the claim", async () => {
    const { grant } = await approved();
    vi.mocked(backend.claim).mockImplementation(async () => {
      broker.revokeSession(session.sessionId);
      return { id: "runfixture", plan, leaseUntil: now + 300_000 };
    });
    await expect(broker.claim(grant.capability)).rejects.toThrow("RECONCILE_REQUIRED");
  });
  it("validates all assertion results and binds a terminal report to its own claimed run", async () => {
    const { grant } = await approved();
    await broker.claim(grant.capability);
    await expect(broker.complete(grant.capability, { assertions: [] })).rejects.toThrow("INVALID_REQUEST");
    const result = { assertions: [{ step: 0, passed: false }] };
    await broker.complete(grant.capability, result);
    expect(backend.complete).toHaveBeenCalledWith(session.accessToken, "runfixture", result);
    await expect(broker.complete(grant.capability, result)).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.complete).toHaveBeenCalledTimes(1);
  });
  it("never attempts fail after a completion with an ambiguous response", async () => {
    const { grant } = await approved();
    await broker.claim(grant.capability);
    vi.mocked(backend.complete).mockRejectedValue(new Error("sensitive network details"));
    await expect(broker.complete(grant.capability, { assertions: [{ step: 0, passed: true }] })).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(broker.fail(grant.capability, "execution_failed")).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.fail).not.toHaveBeenCalled();
  });
  it("uses a fresh Convex membership/state check for failure reporting", async () => {
    const { grant } = await approved();
    await broker.claim(grant.capability);
    vi.mocked(backend.fail).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(broker.fail(grant.capability, "cleanup_failed")).rejects.toThrow("RECONCILE_REQUIRED");
    expect(backend.fail).toHaveBeenCalledWith(session.accessToken, "runfixture", "cleanup_failed");
  });
  it("does not record success or invent a failure after the credential expires during execution", async () => {
    const { grant } = await approved();
    await broker.claim(grant.capability);
    now = grant.expiresAt;
    await expect(broker.complete(grant.capability, { assertions: [{ step: 0, passed: true }] })).rejects.toThrow("INVALID_CREDENTIAL");
    await expect(broker.fail(grant.capability, "execution_failed")).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.complete).not.toHaveBeenCalled();
    expect(backend.fail).not.toHaveBeenCalled();
  });
  it("does not approve twice while the initial membership check is pending", async () => {
    let resolve!: (teams: Awaited<ReturnType<WorkerBackend["teams"]>>) => void;
    vi.mocked(backend.teams).mockReturnValue(new Promise((done) => { resolve = done; }));
    const pair = broker.create(secret);
    const approval = broker.approve(pair.requestId, pair.comparison, "teamfixture", session);
    await expect(broker.approve(pair.requestId, pair.comparison, "teamfixture", session)).rejects.toThrow("INVALID_STATE");
    resolve([{ id: "teamfixture", name: "Synthetic team", role: "developer" }]);
    await approval;
    expect(backend.teams).toHaveBeenCalledTimes(1);
  });

  it("keeps a timed-out claim uncertain even when the backend later returns a run", async () => {
    vi.useFakeTimers();
    const { grant } = await approved();
    let resolve!: (value: Awaited<ReturnType<WorkerBackend["claim"]>>) => void;
    vi.mocked(backend.claim).mockReturnValue(new Promise(done => { resolve = done; }));
    const rejected = expect(broker.claim(grant.capability)).rejects.toThrow("RECONCILE_REQUIRED");
    await vi.advanceTimersByTimeAsync(REPORT_BUDGET_MS);
    await rejected;
    resolve({ id: "runfixture", plan, leaseUntil: now + 300_000 });
    await vi.advanceTimersByTimeAsync(0);
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    await expect(broker.complete(grant.capability, { assertions: [{ step: 0, passed: true }] })).rejects.toThrow("INVALID_STATE");
    expect(backend.claim).toHaveBeenCalledTimes(1);
    expect(backend.complete).not.toHaveBeenCalled();
    expect(backend.fail).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["complete", "fail"] as const)("closes the capability before a timed-out %s and never permits a second terminal write", async (action) => {
    vi.useFakeTimers();
    const { grant } = await approved();
    await broker.claim(grant.capability);
    let resolve!: () => void;
    vi.mocked(backend[action]).mockReturnValue(new Promise<void>(done => { resolve = done; }));
    const result = { assertions: [{ step: 0, passed: true }] };
    const pending = action === "complete" ? broker.complete(grant.capability, result) : broker.fail(grant.capability, "cleanup_failed");
    const rejected = expect(pending).rejects.toThrow("RECONCILE_REQUIRED");
    await vi.advanceTimersByTimeAsync(REPORT_BUDGET_MS);
    await rejected;
    resolve();
    await vi.advanceTimersByTimeAsync(0);
    await expect(broker.complete(grant.capability, result)).rejects.toThrow("INVALID_CREDENTIAL");
    await expect(broker.fail(grant.capability, "execution_failed")).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend[action]).toHaveBeenCalledTimes(1);
    expect(backend[action === "complete" ? "fail" : "complete"]).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
