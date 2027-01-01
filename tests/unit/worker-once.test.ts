import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { executeWorkerOnce, requireWorkerExecution, type WorkerOperations } from "../../src/lib/factory/worker-once";
import { AnchorError } from "../../src/lib/integrations/anchor";
import { BROWSER_BUDGET_MS, CLEANUP_BUDGET_MS } from "../../src/lib/domain/worker";

const plan = { version: 1 as const, origin: "https://checkout.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }] };
const result = { assertions: [{ step: 0, passed: false }] };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => vi.useRealTimers());

describe("single-shot paired worker with no paid calls", () => {
  let client: WorkerOperations;
  let validate: Mock<Parameters<typeof executeWorkerOnce>[1]>;
  let execute: Mock<Parameters<typeof executeWorkerOnce>[2]>;
  beforeEach(() => {
    client = { claim: vi.fn().mockResolvedValue({ id: "runfixture", plan, leaseUntil: Date.now() + 300_000 }), complete: vi.fn().mockResolvedValue(undefined), fail: vi.fn().mockResolvedValue(undefined) };
    validate = vi.fn().mockResolvedValue(plan);
    execute = vi.fn().mockResolvedValue(result);
  });
  it("requires the execute flag and opt-ins before pairing or claiming", () => {
    expect(() => requireWorkerExecution([], {})).toThrow("DISABLED");
    expect(() => requireWorkerExecution(["--execute"], {})).toThrow("DISABLED");
    expect(() => requireWorkerExecution(["--execute"], { REPRORELAY_ENABLE_ANCHOR: "true", ANCHORBROWSER_API_KEY: "synthetic" })).toThrow("DISABLED");
    expect(() => requireWorkerExecution(["--execute"], { REPRORELAY_ENABLE_ANCHOR: "true", ANCHORBROWSER_API_KEY: "synthetic", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://localhost:3000" })).not.toThrow();
  });
  it("accepts a single validated exact run only with every execution gate", () => {
    const env = { REPRORELAY_ENABLE_ANCHOR: "true", ANCHORBROWSER_API_KEY: "synthetic", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://localhost:3000" };
    expect(requireWorkerExecution(["--execute", "--run-id", "runfixture"], env)).toEqual({ runId: "runfixture" });
    for (const args of [["--execute", "--run-id"], ["--execute", "--run-id", "../other"], ["--execute", "--run-id", "runfixture", "--run-id", "otherrun"], ["--run-id", "runfixture"]]) {
      expect(() => requireWorkerExecution(args, env)).toThrow("DISABLED");
    }
    expect(() => requireWorkerExecution(["--execute", "--run-id", "runfixture"], { ...env, REPRORELAY_ENABLE_ANCHOR: "false" })).toThrow("DISABLED");
  });
  it("does not execute or poll when the approved queue is empty", async () => {
    vi.mocked(client.claim).mockResolvedValue(null);
    expect(await executeWorkerOnce(client, validate, execute)).toBe("empty");
    expect(client.claim).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
  });
  it("records assertion mismatch as completed and supplies a bounded abort signal", async () => {
    expect(await executeWorkerOnce(client, validate, execute)).toBe("completed");
    expect(client.complete).toHaveBeenCalledWith(result);
    expect(client.fail).not.toHaveBeenCalled();
    expect(execute.mock.calls[0][2]).toBeInstanceOf(AbortSignal);
  });
  it("does not report failure after an ambiguous completion", async () => {
    vi.mocked(client.complete).mockRejectedValue(new Error("sensitive response"));
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(client.fail).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("reports cleanup failure once without replaying the browser", async () => {
    execute.mockRejectedValue(new AnchorError("cleanup_failed"));
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("INVALID_STATE");
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("cleanup_failed");
    expect(client.complete).not.toHaveBeenCalled();
  });
  it("stops without execution if workflow output differs from the approved plan", async () => {
    validate.mockResolvedValue({ ...plan, path: "/different" });
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("INVALID_STATE");
    expect(execute).not.toHaveBeenCalled();
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("execution_failed");
  });
  it("does not invent an execution failure report after an ambiguous claim", async () => {
    vi.mocked(client.claim).mockRejectedValue(new Error("sensitive claim response"));
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(client.fail).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
  it("does not claim when the operator has already interrupted execution", async () => {
    await expect(executeWorkerOnce(client, validate, execute, AbortSignal.abort())).rejects.toThrow("INVALID_STATE");
    expect(client.claim).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
  it("stops before browser execution if the lease cannot cover the bounded attempt", async () => {
    vi.mocked(client.claim).mockResolvedValue({ id: "runfixture", plan, leaseUntil: Date.now() + 10_000 });
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("INVALID_STATE");
    expect(execute).not.toHaveBeenCalled();
  });

  it("bounds a stalled workflow and ignores its late valid output", async () => {
    vi.useFakeTimers();
    const workflow = deferred<typeof plan>();
    validate.mockReturnValue(workflow.promise);
    const rejected = expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("INVALID_STATE");
    await vi.advanceTimersByTimeAsync(5000);
    await rejected;
    workflow.resolve(plan);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.claim).toHaveBeenCalledTimes(1);
    expect(validate).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
    expect(client.complete).not.toHaveBeenCalled();
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("execution_failed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not execute if an interruption arrives while validation is in flight", async () => {
    const controller = new AbortController();
    validate.mockImplementation(async () => { controller.abort(); return plan; });
    await expect(executeWorkerOnce(client, validate, execute, controller.signal)).rejects.toThrow("INVALID_STATE");
    expect(execute).not.toHaveBeenCalled();
    expect(client.complete).not.toHaveBeenCalled();
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("execution_failed");
  });

  it("forwards interruption to active execution without replay or completion", async () => {
    const controller = new AbortController();
    const started = deferred<AbortSignal>();
    execute.mockImplementation((_plan, _dir, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("synthetic interruption")), { once: true });
      started.resolve(signal);
    }));
    const rejected = expect(executeWorkerOnce(client, validate, execute, controller.signal)).rejects.toThrow("INVALID_STATE");
    const signal = await started.promise;
    controller.abort();
    await rejected;
    expect(signal.aborted).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("execution_failed");
    expect(client.complete).not.toHaveBeenCalled();
  });

  it("bounds stalled execution and cannot complete from a late browser result", async () => {
    vi.useFakeTimers();
    const browser = deferred<typeof result>();
    execute.mockReturnValue(browser.promise);
    const rejected = expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("INVALID_STATE");
    await vi.advanceTimersByTimeAsync(BROWSER_BUDGET_MS + CLEANUP_BUDGET_MS);
    await rejected;
    browser.resolve(result);
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(client.complete).not.toHaveBeenCalled();
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("execution_failed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([{ assertions: [] }, { assertions: [{ step: 1, passed: true }] }])("refuses a malformed executor result rather than recording completion: %j", async (invalid) => {
    execute.mockResolvedValue(invalid);
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow("INVALID_STATE");
    expect(client.complete).not.toHaveBeenCalled();
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("execution_failed");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("requires reconciliation after failure reporting is lost and never retries either operation", async () => {
    execute.mockRejectedValue(new AnchorError("cleanup_failed"));
    vi.mocked(client.fail).mockRejectedValue(new Error("synthetic private backend details"));
    await expect(executeWorkerOnce(client, validate, execute)).rejects.toThrow(/^RECONCILE_REQUIRED$/);
    expect(client.fail).toHaveBeenCalledExactlyOnceWith("cleanup_failed");
    expect(client.complete).not.toHaveBeenCalled();
    expect(client.claim).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
