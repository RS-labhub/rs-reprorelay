import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkerBroker, type WorkerBackend } from "../../src/lib/factory/worker-broker";
import { dispatchApprovedRuns, requireDispatchExecution, type DispatchOperations } from "../../src/lib/factory/worker-dispatch";
import { DISPATCH_HEARTBEAT_MS, DISPATCH_POLL_MS } from "../../src/lib/domain/dispatch";
import { WorkerError } from "../../src/lib/domain/worker";

// Node's promise timers do not use Vitest's clock. Keep the scheduler deterministic and abortable.
vi.mock("node:timers/promises", () => ({ setTimeout: (ms: number, _value: undefined, options: { signal: AbortSignal }) => new Promise<void>((resolve, reject) => {
  const done = () => { options.signal.removeEventListener("abort", abort); resolve(); };
  const timer = setTimeout(done, ms);
  const abort = () => { clearTimeout(timer); options.signal.removeEventListener("abort", abort); reject(new Error("Synthetic timer aborted")); };
  options.signal.addEventListener("abort", abort, { once: true });
  if (options.signal.aborted) abort();
}) }));

const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="panel"]', expected: "Open" }] };
const result = { assertions: [{ step: 0, passed: false }] };
const proof = "p".repeat(43);
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

async function paired(maxRuns = 2) {
  const backend: WorkerBackend = {
    teams: vi.fn().mockResolvedValue([{ id: "teamfixture", name: "Synthetic", role: "developer" }]),
    claim: vi.fn().mockResolvedValue({ id: "runfixture", plan, leaseUntil: Date.now() + 300_000 }),
    complete: vi.fn().mockResolvedValue(undefined), fail: vi.fn().mockResolvedValue(undefined),
    dispatch: { register: vi.fn().mockResolvedValue("workerfixture"), heartbeat: vi.fn().mockResolvedValue(undefined), progress: vi.fn().mockResolvedValue(undefined), stop: vi.fn().mockResolvedValue(undefined) },
  };
  const broker = new WorkerBroker(backend);
  const pair = broker.create(proof, undefined, { maxRuns });
  const session = { subject: "user_synthetic", sessionId: "synthetic", accessToken: "synthetic-token", expiresAt: Date.now() + 600_000 };
  await broker.approve(pair.requestId, pair.comparison, "teamfixture", session);
  const grant = broker.redeem(pair.requestId, proof);
  if (grant.status !== "approved") throw new Error("Synthetic pairing failed");
  return { broker, backend, grant, pair, session };
}

describe("bounded dispatcher capability", () => {
  it("preserves and displays the exact allowance without allowing exact-run mixing", async () => {
    const { broker, pair, session, grant } = await paired(3);
    expect(grant.dispatch).toEqual({ maxRuns: 3 });
    expect(await broker.context(pair.requestId, session)).toMatchObject({ dispatch: { maxRuns: 3 } });
    expect(() => broker.create(proof, "runfixture", { maxRuns: 3 })).toThrow("INVALID_REQUEST");
    expect(() => broker.create(proof, undefined, { maxRuns: 6 })).toThrow("INVALID_REQUEST");
  });
  it("cannot claim before registration and registers only once", async () => {
    const { broker, backend, grant } = await paired();
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    await broker.startDispatch(grant.capability);
    await expect(broker.startDispatch(grant.capability)).rejects.toThrow("INVALID_STATE");
    expect(backend.dispatch!.register).toHaveBeenCalledExactlyOnceWith("synthetic-token", "teamfixture", { maxRuns: 2 }, grant.expiresAt);
  });
  it("polls confirmed empty claims, reports a completed mismatch and never exceeds its allowance", async () => {
    const { broker, backend, grant } = await paired(1);
    vi.mocked(backend.claim).mockResolvedValueOnce(null);
    await broker.startDispatch(grant.capability);
    expect(await broker.claim(grant.capability)).toBeNull();
    expect(await broker.claim(grant.capability)).toMatchObject({ id: "runfixture" });
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    await broker.progress(grant.capability, "validating");
    await broker.complete(grant.capability, result);
    expect(backend.complete).toHaveBeenCalledExactlyOnceWith("synthetic-token", "runfixture", result, "workerfixture");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    expect(backend.claim).toHaveBeenCalledTimes(2);
  });
  it.each(["claim", "complete", "progress", "heartbeat"] as const)("never issues another claim after uncertain %s", async operation => {
    const { broker, backend, grant } = await paired();
    await broker.startDispatch(grant.capability);
    if (operation === "claim") vi.mocked(backend.claim).mockRejectedValueOnce(new Error("Synthetic lost claim response"));
    else await broker.claim(grant.capability);
    if (operation === "complete") vi.mocked(backend.complete).mockRejectedValueOnce(new Error("Synthetic committed but lost completion"));
    if (operation === "progress") vi.mocked(backend.dispatch!.progress).mockRejectedValueOnce(new Error("Synthetic lost progress response"));
    if (operation === "heartbeat") vi.mocked(backend.dispatch!.heartbeat).mockRejectedValueOnce(new Error("Synthetic access loss"));
    const action = operation === "claim" ? broker.claim(grant.capability) : operation === "complete" ? broker.complete(grant.capability, result) : operation === "progress" ? broker.progress(grant.capability, "validating") : broker.heartbeat(grant.capability);
    await expect(action).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    expect(backend.claim).toHaveBeenCalledTimes(1);
    expect(backend.fail).not.toHaveBeenCalled();
    await broker.stopDispatch(grant.capability);
    expect(backend.dispatch!.stop).toHaveBeenCalledOnce();
  });
  it("reserves concurrent claims before awaiting the backend", async () => {
    const { broker, backend, grant } = await paired();
    await broker.startDispatch(grant.capability);
    let resolve!: (value: null) => void;
    vi.mocked(backend.claim).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const first = broker.claim(grant.capability);
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    resolve(null); expect(await first).toBeNull();
    expect(backend.claim).toHaveBeenCalledOnce();
  });
  it("resets session journal state only after confirmed completion before a second run", async () => {
    const { broker, backend, grant } = await paired(2);
    backend.session = vi.fn().mockResolvedValue(undefined);
    await broker.startDispatch(grant.capability);
    for (let index = 0; index < 2; index++) {
      await broker.claim(grant.capability);
      await broker.session(grant.capability, { phase: "creating" });
      await broker.session(grant.capability, { phase: "created", sessionId: `synthetic-session-${index}` });
      await broker.session(grant.capability, { phase: "closed" });
      await broker.complete(grant.capability, result);
    }
    expect(backend.complete).toHaveBeenCalledTimes(2);
    expect(backend.session).toHaveBeenCalledTimes(6);
  });
  it("does not reopen a dispatcher after heartbeat failure during an in-flight completion", async () => {
    const { broker, backend, grant } = await paired(2);
    await broker.startDispatch(grant.capability); await broker.claim(grant.capability);
    let resolve!: () => void;
    vi.mocked(backend.complete).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const completion = broker.complete(grant.capability, result);
    vi.mocked(backend.dispatch!.heartbeat).mockRejectedValueOnce(new Error("Synthetic access loss"));
    await expect(broker.heartbeat(grant.capability)).rejects.toThrow("RECONCILE_REQUIRED");
    resolve(); await expect(completion).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
  });
  it.each([null, { id: "runfixture", plan, leaseUntil: Date.now() + 300_000 }])("does not revive an uncertain dispatcher when a claim settles with %j", async value => {
    const { broker, backend, grant } = await paired(2);
    await broker.startDispatch(grant.capability);
    let settle!: (run: typeof value) => void;
    vi.mocked(backend.claim).mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
    const claim = broker.claim(grant.capability);
    vi.mocked(backend.dispatch!.heartbeat).mockRejectedValueOnce(new Error("Synthetic heartbeat denied during claim"));
    await expect(broker.heartbeat(grant.capability)).rejects.toThrow("RECONCILE_REQUIRED");
    settle(value);
    await expect(claim).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_STATE");
    expect(backend.claim).toHaveBeenCalledOnce();
    expect(backend.complete).not.toHaveBeenCalled();
    expect(backend.fail).not.toHaveBeenCalled();
  });
});

describe("automatic dispatch loop without provider calls", () => {
  function fixture() {
    const client: DispatchOperations = { startDispatch: vi.fn().mockResolvedValue(undefined), heartbeat: vi.fn().mockResolvedValue(undefined), claim: vi.fn().mockResolvedValue({ id: "runfixture", plan, leaseUntil: Date.now() + 300_000 }), complete: vi.fn().mockResolvedValue(undefined), fail: vi.fn().mockResolvedValue(undefined), progress: vi.fn().mockResolvedValue(undefined) };
    const execute = vi.fn().mockImplementation(async (_plan, _path, _signal, cleanup) => { await cleanup(); return result; });
    return { client, execute, validate: vi.fn().mockImplementation(async value => value), expiresAt: Date.now() + 500_000 };
  }
  it("requires explicit opt-ins and an explicit bounded budget", () => {
    const env = { REPRORELAY_ENABLE_ANCHOR: "true", REPRORELAY_ENABLE_WORKER_BROKER: "true", ANCHORBROWSER_API_KEY: "synthetic-key", REPRORELAY_WORKER_ORIGIN: "http://127.0.0.1:3000" };
    expect(requireDispatchExecution(["--execute", "--max-runs", "2"], env)).toEqual({ maxRuns: 2 });
    for (const args of [[], ["--execute"], ["--execute", "--max-runs", "0"], ["--execute", "--max-runs", "6"], ["--execute", "--max-runs", "2", "--retry"]]) expect(() => requireDispatchExecution(args, env)).toThrow("DISABLED");
    expect(() => requireDispatchExecution(["--execute", "--max-runs", "1"], { ...env, REPRORELAY_ENABLE_ANCHOR: "false" })).toThrow("DISABLED");
  });
  it("waits through an empty queue and executes after approval without another operator action", async () => {
    vi.useFakeTimers();
    const h = fixture();
    vi.mocked(h.client.claim).mockResolvedValueOnce(null);
    const work = dispatchApprovedRuns(h.client, { maxRuns: 1 }, h.expiresAt, h.validate, h.execute);
    await vi.advanceTimersByTimeAsync(DISPATCH_POLL_MS - 1);
    expect(h.execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await work).toBe(1);
    expect(h.client.claim).toHaveBeenCalledTimes(2);
    expect(h.execute).toHaveBeenCalledOnce();
    expect(h.client.progress).toHaveBeenCalledWith("cleanup");
    expect(h.client.complete).toHaveBeenCalledWith(result);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("stops at its allowance even if additional work exists", async () => {
    const h = fixture();
    expect(await dispatchApprovedRuns(h.client, { maxRuns: 2 }, h.expiresAt, h.validate, h.execute)).toBe(2);
    expect(h.client.claim).toHaveBeenCalledTimes(2);
  });
  it.each(["claim", "complete"] as const)("stops on lost %s response without replay or failure overwrite", async operation => {
    const h = fixture();
    vi.mocked(h.client[operation]).mockRejectedValueOnce(new WorkerError("RECONCILE_REQUIRED"));
    await expect(dispatchApprovedRuns(h.client, { maxRuns: 2 }, h.expiresAt, h.validate, h.execute)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(h.client.claim).toHaveBeenCalledOnce();
    expect(h.client.fail).not.toHaveBeenCalled();
    expect(h.execute).toHaveBeenCalledTimes(operation === "claim" ? 0 : 1);
  });
  it("stops on heartbeat failure while idle without claiming again", async () => {
    vi.useFakeTimers();
    const h = fixture();
    vi.mocked(h.client.claim).mockResolvedValue(null);
    vi.mocked(h.client.heartbeat).mockRejectedValueOnce(new Error("Synthetic membership loss"));
    const work = dispatchApprovedRuns(h.client, { maxRuns: 2 }, h.expiresAt, h.validate, h.execute);
    const rejected = expect(work).rejects.toThrow("RECONCILE_REQUIRED");
    await vi.advanceTimersByTimeAsync(DISPATCH_HEARTBEAT_MS);
    await rejected;
    expect(h.client.claim).toHaveBeenCalledTimes(2);
    expect(h.execute).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
