import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../src/app/sign-out/route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), signOut: vi.fn(), revoke: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: mocks.auth, signOut: mocks.signOut }));
vi.mock("@/lib/config", () => ({ authConfigured: () => true }));
vi.mock("@/lib/integrations/worker-server", () => ({ revokeLocalWorkerSession: mocks.revoke }));

describe("local sign-out revocation", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { id: "user_synthetic" }, sessionId: "sid_synthetic" }); });
  it("revokes the server-derived session before WorkOS sign-out", async () => {
    mocks.signOut.mockImplementation(async () => { expect(mocks.revoke).toHaveBeenCalledExactlyOnceWith("sid_synthetic"); });
    await POST(new NextRequest("http://localhost:3000/sign-out", { method: "POST", headers: { origin: "http://localhost:3000" } }));
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });
  it("does not allow cross-origin sign-out to revoke a worker", async () => {
    const response = await POST(new NextRequest("http://localhost:3000/sign-out", { method: "POST", headers: { origin: "https://evil.reprorelay.dev" } }));
    expect(response?.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
  it("does not claim sign-out succeeded when session invalidation cannot be established", async () => {
    mocks.auth.mockRejectedValue(new Error("synthetic-sensitive-error"));
    const response = await POST(new NextRequest("http://localhost:3000/sign-out", { method: "POST", headers: { origin: "http://localhost:3000" } }));
    expect(response?.status).toBe(503);
    expect(await response?.text()).not.toContain("synthetic-sensitive-error");
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});
