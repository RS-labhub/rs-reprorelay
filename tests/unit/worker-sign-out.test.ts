import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../../src/app/sign-out/route";
import { redirect } from "next/navigation";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), signOut: vi.fn(), revoke: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: mocks.auth, signOut: mocks.signOut }));
vi.mock("@/lib/config", () => ({ authConfigured: () => true }));
vi.mock("@/lib/integrations/worker-server", () => ({ revokeLocalWorkerSession: mocks.revoke }));

describe("local sign-out revocation", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("uses only the configured origin for the registered signed-out return", async () => {
    vi.stubEnv("NEXT_PUBLIC_WORKOS_REDIRECT_URI", "https://app.example.test/callback");
    mocks.signOut.mockImplementationOnce(() => redirect("https://example.test/logout"));
    const response = await POST(new NextRequest("https://app.example.test/sign-out?returnTo=https://other.example.test", { method: "POST", headers: { origin: "https://app.example.test" } }));
    expect(response.status).toBe(303);
    expect(mocks.signOut).toHaveBeenCalledWith({ returnTo: "https://app.example.test/sign-in?signedOut=1" });
  });
  it.each([null, "null"])("rejects missing and opaque origins (%s)", async origin => {
    const response = await POST(new NextRequest("https://app.example.test/sign-out", { method: "POST", headers: origin ? { origin } : {} }));
    expect(response.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it("offers a private retry when provider sign-out fails", async () => {
    mocks.signOut.mockRejectedValueOnce(new Error("private provider error"));
    const response = await POST(new NextRequest("https://app.example.test/sign-out", { method: "POST", headers: { origin: "https://app.example.test" } }));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const html = await response.text();
    expect(html).toContain("Retry sign-out");
    expect(html).not.toContain("private provider error");
  });
  beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { id: "user_synthetic" }, sessionId: "sid_synthetic" }); });
  it("keeps GET harmless and converts the SDK logout redirect into a GET handoff", async () => {
    expect(GET().headers.get("location")).toBe("/sign-in");
    expect(mocks.signOut).not.toHaveBeenCalled();
    mocks.signOut.mockImplementationOnce(() => redirect("https://example.test/logout"));
    const response = await POST(new NextRequest("http://localhost:3000/sign-out", { method: "POST", headers: { origin: "http://localhost:3000" } }));
    expect(response?.status).toBe(303);
    expect(response?.headers.get("location")).toBe("https://example.test/logout");
  });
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
