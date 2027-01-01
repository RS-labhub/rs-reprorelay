import { describe, expect, it, vi } from "vitest";
import { WorkerBroker, type WorkerBackend } from "../../src/lib/factory/worker-broker";
import { executeWorkerOnce, requireWorkerExecution, type WorkerOperations } from "../../src/lib/factory/worker-once";
import { handleWorkerCli } from "../../src/lib/factory/worker-http";
import { syntheticWebm } from "../fixtures/synthetic-webm";
import { AnchorError } from "../../src/lib/integrations/anchor";

const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="status"]', expected: "Ready" }] };
const result = { assertions: [{ step: 0, passed: false }] };
const env = { NODE_ENV: "production", REPRORELAY_ENABLE_ANCHOR: "true", ANCHORBROWSER_API_KEY: "synthetic", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://127.0.0.1:3000" };
async function brokerSetup(recordVideo = true, scoped = true) {
  const backend: WorkerBackend = {
    teams: vi.fn(async () => [{ id: "team1", name: "Synthetic", role: "developer" as const }]),
    claim: vi.fn(async () => ({ id: "run1", plan, leaseUntil: Date.now() + 300_000, ...(recordVideo ? { recordVideo: true as const } : {}) })),
    complete: vi.fn(), fail: vi.fn(), video: { begin: vi.fn(async () => "video1"), append: vi.fn(), finish: vi.fn() },
  };
  const broker = new WorkerBroker(backend); const proof = "s".repeat(43);
  const pair = broker.create(proof, scoped ? "run1" : undefined);
  await broker.approve(pair.requestId, pair.comparison, "team1", { subject: "user_synthetic", sessionId: "syntheticSession", accessToken: "syntheticPrivateToken", expiresAt: Date.now() + 600_000 });
  const grant = broker.redeem(pair.requestId, proof); if (grant.status !== "approved") throw new Error("Synthetic pairing failed");
  return { broker, backend, secret: grant.capability };
}
function worker(): WorkerOperations {
  return { claim: vi.fn(async () => ({ id: "run1", plan, leaseUntil: Date.now() + 300_000, recordVideo: true as const })), complete: vi.fn(), fail: vi.fn(), uploadVideo: vi.fn() };
}
describe("explicit replay recording worker integration", () => {
  it("requires an exact-run flag plus independent recording and execution opt-ins", () => {
    const args = ["--execute", "--run-id", "run1", "--record-video"];
    expect(() => requireWorkerExecution(args, env)).toThrow("DISABLED");
    expect(() => requireWorkerExecution(["--execute", "--record-video"], { ...env, REPRORELAY_ENABLE_REPLAY_VIDEO: "true" })).toThrow("DISABLED");
    expect(requireWorkerExecution(args, { ...env, REPRORELAY_ENABLE_REPLAY_VIDEO: "true" })).toEqual({ runId: "run1", recordVideo: true });
  });
  it("does not record ordinary plans even when an upload operation exists", async () => {
    const client = worker(); vi.mocked(client.claim).mockResolvedValue({ id: "run1", plan, leaseUntil: Date.now() + 300_000 });
    const execute = vi.fn<Parameters<typeof executeWorkerOnce>[2]>(async () => result);
    expect(await executeWorkerOnce(client, async x => x, execute)).toBe("completed");
    expect(execute.mock.calls[0]?.[5]).toBeUndefined(); expect(client.uploadVideo).not.toHaveBeenCalled();
  });
  it("forwards only a consented capture after successful execution and cleanup, preserving completed mismatches", async () => {
    const client = worker(); const bytes = syntheticWebm();
    const execute: Parameters<typeof executeWorkerOnce>[2] = async (_plan, _dir, _signal, cleanup, _lifecycle, recording) => { expect(recording).toBeDefined(); await cleanup(); await recording!.save(bytes); return result; };
    expect(await executeWorkerOnce(client, async x => x, execute)).toBe("completed");
    expect(client.uploadVideo).toHaveBeenCalledExactlyOnceWith(bytes); expect(client.complete).toHaveBeenCalledExactlyOnceWith(result); expect(client.fail).not.toHaveBeenCalled();
  });
  it("persists results once after an uncertain media response and never retries the upload or browser", async () => {
    const client = worker(); vi.mocked(client.uploadVideo!).mockRejectedValue(new Error("synthetic lost response"));
    const execute: Parameters<typeof executeWorkerOnce>[2] = vi.fn(async (_p, _d, _s, _c, _l, sink) => { await sink!.save(syntheticWebm()); return result; });
    await expect(executeWorkerOnce(client, async x => x, execute)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(execute).toHaveBeenCalledTimes(1); expect(client.claim).toHaveBeenCalledTimes(1); expect(client.uploadVideo).toHaveBeenCalledTimes(1); expect(client.complete).toHaveBeenCalledExactlyOnceWith(result); expect(client.fail).not.toHaveBeenCalled();
  });
  it("does not upload partial media or complete a run after paid-browser cleanup failure", async () => {
    const client = worker();
    await expect(executeWorkerOnce(client, async x => x, async () => { throw new AnchorError("cleanup_failed"); })).rejects.toThrow("INVALID_STATE");
    expect(client.uploadVideo).not.toHaveBeenCalled(); expect(client.complete).not.toHaveBeenCalled(); expect(client.fail).toHaveBeenCalledExactlyOnceWith("cleanup_failed");
  });
  it("requires exact grant scope and rejects an unsolicited recording claim", async () => {
    const s = await brokerSetup(); await expect(s.broker.claim(s.secret)).rejects.toThrow("RECONCILE_REQUIRED");
    const unscoped = await brokerSetup(true, false); await expect(unscoped.broker.claim(unscoped.secret, true)).rejects.toThrow("INVALID_REQUEST"); expect(unscoped.backend.claim).not.toHaveBeenCalled();
  });
  it("keeps the upload bound to the claimed team and run without exposing a storage identifier", async () => {
    const s = await brokerSetup(); await s.broker.claim(s.secret, true);
    await s.broker.videoOperation(s.secret, "begin"); await expect(s.broker.videoOperation(s.secret, "begin")).rejects.toThrow("INVALID_STATE");
    const bytes = syntheticWebm(); await s.broker.videoOperation(s.secret, "append", bytes); await s.broker.videoOperation(s.secret, "finish");
    expect(s.backend.claim).toHaveBeenCalledExactlyOnceWith("syntheticPrivateToken", "team1", "run1", undefined, true);
    expect(s.backend.video!.begin).toHaveBeenCalledExactlyOnceWith("syntheticPrivateToken", "team1", "run1");
    expect(s.backend.video!.append).toHaveBeenCalledExactlyOnceWith("syntheticPrivateToken", "team1", "video1", 0, bytes);
    await expect(s.broker.videoOperation(s.secret, "append", bytes)).rejects.toThrow("INVALID_STATE");
  });
  it("reserves each upload operation before awaiting and locks an uncertain chunk against replay", async () => {
    const s = await brokerSetup(); await s.broker.claim(s.secret, true); await s.broker.videoOperation(s.secret, "begin");
    let reject!: (error: Error) => void; vi.mocked(s.backend.video!.append).mockReturnValue(new Promise((_resolve, fail) => { reject = fail; }));
    const first = s.broker.videoOperation(s.secret, "append", syntheticWebm());
    await expect(s.broker.videoOperation(s.secret, "append", syntheticWebm())).rejects.toThrow("INVALID_STATE"); reject(new Error("lost reply")); await expect(first).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(s.broker.videoOperation(s.secret, "finish")).rejects.toThrow("INVALID_STATE"); expect(s.backend.video!.append).toHaveBeenCalledTimes(1);
    await s.broker.complete(s.secret, result); expect(s.backend.complete).toHaveBeenCalledTimes(1);
  });
  it("denies video endpoints when either server opt-in is absent and enforces bounded raw chunks", async () => {
    const s = await brokerSetup(); await s.broker.claim(s.secret, true);
    const request = (body: BodyInit, contentType: string) => new Request("http://127.0.0.1:3000/api/worker/video-chunk", { method: "POST", headers: { host: "127.0.0.1:3000", authorization: `Bearer ${s.secret}`, "content-type": contentType }, body });
    expect((await handleWorkerCli(request(syntheticWebm(), "application/octet-stream"), "video-chunk", s.broker, env)).status).toBe(404);
    const enabled = { ...env, REPRORELAY_ENABLE_REPLAY_VIDEO: "true" };
    expect((await handleWorkerCli(request(new ArrayBuffer(512 * 1024 + 1), "application/octet-stream"), "video-chunk", s.broker, enabled)).status).toBe(400);
    expect((await handleWorkerCli(request("{}", "application/json"), "video-chunk", s.broker, enabled)).status).toBe(400);
    expect(s.backend.video!.append).not.toHaveBeenCalled();
  });
});
