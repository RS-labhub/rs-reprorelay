import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { localWorkerBroker, revokeLocalWorkerSession } from "../../src/lib/integrations/worker-server";

const mocks = vi.hoisted(() => ({ query: vi.fn(), mutation: vi.fn(), options: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: vi.fn() }));
vi.mock("convex/browser", () => ({
  ConvexHttpClient: class {
    constructor(url: string, options: unknown) { mocks.options(url, options); }
    query = mocks.query;
    mutation = mocks.mutation;
  },
}));

describe("single-process broker integration (no vendor calls)", () => {
  beforeEach(() => {
    vi.stubEnv("REPRORELAY_WORKER_ORIGIN", "http://localhost:3000");
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://synthetic.convex.cloud");
    vi.stubEnv("WORKOS_CLIENT_ID", "client_synthetic");
    localWorkerBroker().clear();
    mocks.query.mockResolvedValue([{ team: { _id: "teamfixture", name: "Synthetic team" }, role: "developer" }]);
    mocks.mutation.mockResolvedValue(null);
  });
  afterEach(() => { localWorkerBroker().clear(); vi.unstubAllEnvs(); vi.clearAllMocks(); });

  it("shares its process owner across module reloads, without serializing credentials", async () => {
    const broker = localWorkerBroker();
    const pair = broker.create("p".repeat(43));
    vi.resetModules();
    const reloaded = await import("../../src/lib/integrations/worker-server");
    expect(reloaded.localWorkerBroker()).toBe(broker);
    expect(reloaded.localWorkerBroker().redeem(pair.requestId, "p".repeat(43))).toEqual({ status: "pending" });
  });
  it("invalidates old state on configuration changes", () => {
    const old = localWorkerBroker();
    const pair = old.create("p".repeat(43));
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://different-synthetic.convex.cloud");
    expect(localWorkerBroker()).not.toBe(old);
    expect(() => old.redeem(pair.requestId, "p".repeat(43))).toThrow("PAIRING_UNAVAILABLE");
  });
  it("uses only the fixed generated user-scoped API and revokes the original session", async () => {
    const broker = localWorkerBroker();
    const proof = "p".repeat(43);
    const pair = broker.create(proof);
    await broker.approve(pair.requestId, pair.comparison, "teamfixture", { subject: "user_synthetic", sessionId: "sid_synthetic", accessToken: "synthetic-access-token", expiresAt: Date.now() + 600_000 });
    expect(getFunctionName(mocks.query.mock.calls[0][0])).toBe("teams:mine");
    expect(mocks.options.mock.calls[0][1]).toMatchObject({ auth: "synthetic-access-token", logger: false });
    const grant = broker.redeem(pair.requestId, proof);
    if (grant.status !== "approved") throw new Error("Synthetic approval failed");
    revokeLocalWorkerSession("sid_synthetic");
    await expect(broker.claim(grant.capability)).rejects.toThrow("INVALID_CREDENTIAL");
    expect(mocks.mutation).not.toHaveBeenCalled();
  });
  it("forwards exact-run scope only to the fixed membership-authorized claim mutation", async () => {
    const broker = localWorkerBroker();
    const proof = "p".repeat(43);
    const pair = broker.create(proof, "runfixture");
    await broker.approve(pair.requestId, pair.comparison, "teamfixture", { subject: "user_synthetic", sessionId: "sid_synthetic", accessToken: "synthetic-access-token", expiresAt: Date.now() + 600_000 });
    const grant = broker.redeem(pair.requestId, proof);
    if (grant.status !== "approved") throw new Error("Synthetic approval failed");
    expect(await broker.claim(grant.capability)).toBeNull();
    expect(mocks.mutation).toHaveBeenCalledTimes(1);
    expect(getFunctionName(mocks.mutation.mock.calls[0][0])).toBe("runs:claimNext");
    expect(mocks.mutation.mock.calls[0][1]).toEqual({ teamId: "teamfixture", runId: "runfixture" });
  });
});
