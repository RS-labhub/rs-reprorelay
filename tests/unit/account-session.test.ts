import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../src/app/account/session/route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), configured: vi.fn(), get: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: mocks.auth, getWorkOS: () => ({ get: mocks.get }) }));
vi.mock("@/lib/config", () => ({ authConfigured: mocks.configured }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.configured.mockReturnValue(true);
  mocks.get.mockResolvedValue({ data: { data: [{ id: "session_test", user_id: "user_test", status: "active", expires_at: "2099-01-01T00:00:00Z" }], list_metadata: { after: null } } });
});
afterEach(() => vi.restoreAllMocks());

describe("private account session check", () => {
  it("fails closed without configuration before checking a session", async () => {
    mocks.configured.mockReturnValue(false);
    expect((await GET()).status).toBe(503);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it.each([{ user: null }, { user: { id: "user_test" } }, { user: { id: "user_test" }, sessionId: "" }])("denies missing identity or session binding", async result => {
    mocks.auth.mockResolvedValue(result);
    const response = await GET();
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("user_test");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("returns only the server-derived session binding, with no identity, roles or tokens", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "user_test", email: "synthetic@example.test" }, sessionId: "session_test", accessToken: "synthetic-access", role: "owner" });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sessionId: "session_test" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith("/user_management/users/user_test/sessions", { query: { limit: 100 }, maxRetries: 0, signal: expect.any(AbortSignal) });
  });
  it.each([
    { id: "session_test", user_id: "user_test", status: "revoked", expires_at: "2099-01-01T00:00:00Z" },
    { id: "session_test", user_id: "user_test", status: "expired", expires_at: "2099-01-01T00:00:00Z" },
    { id: "session_test", user_id: "user_test", status: "active", expires_at: "2000-01-01T00:00:00Z" },
    { id: "session_other", user_id: "user_test", status: "active", expires_at: "2099-01-01T00:00:00Z" },
    { id: "session_test", user_id: "user_other", status: "active", expires_at: "2099-01-01T00:00:00Z" },
  ])("denies ended, missing or mismatched provider sessions despite a valid local token", async providerSession => {
    mocks.auth.mockResolvedValue({ user: { id: "user_test" }, sessionId: "session_test" });
    mocks.get.mockResolvedValue({ data: { data: [providerSession], list_metadata: { after: null } } });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
  });
  it("does not treat a truncated session list as established expiration or follow its cursor", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "user_test" }, sessionId: "session_test" });
    mocks.get.mockResolvedValue({ data: { data: [], list_metadata: { after: "private-cursor" } } });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(await response.text()).toBe("");
  });
  it.each([{}, { data: [], list_metadata: null }, { data: [{ id: "session_test", user_id: "user_test", status: "active", expires_at: "invalid" }], list_metadata: {} }])("fails closed on malformed provider data without exposing it", async data => {
    mocks.auth.mockResolvedValue({ user: { id: "user_test" }, sessionId: "session_test" });
    mocks.get.mockResolvedValue({ data });
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
  });
  it("sanitizes provider failures and does not retry", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "user_test" }, sessionId: "session_test" });
    mocks.get.mockRejectedValue(new Error("private-provider-details"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(await response.text()).toBe("");
  });
  it("sanitizes an unavailable session check without claiming expiration", async () => {
    mocks.auth.mockRejectedValue(new Error("private-provider-details"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private-provider-details");
    expect(mocks.auth).toHaveBeenCalledTimes(1);
  });
});
