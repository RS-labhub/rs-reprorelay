import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../src/app/account/session/route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), configured: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: mocks.auth }));
vi.mock("@/lib/config", () => ({ authConfigured: mocks.configured }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.configured.mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe("private account session check", () => {
  it("fails closed without configuration before checking a session", async () => {
    mocks.configured.mockReturnValue(false);
    expect((await GET()).status).toBe(503);
    expect(mocks.auth).not.toHaveBeenCalled();
  });
  it.each([{ user: null }, { user: { id: "user_test" } }, { user: { id: "user_test" }, sessionId: "" }])("denies missing identity or session binding", async result => {
    mocks.auth.mockResolvedValue(result);
    const response = await GET();
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("user_test");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("returns only the server-derived session binding, with no identity, roles or tokens", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "user_test", email: "synthetic@example.test" }, sessionId: "session_test", accessToken: "synthetic-access", role: "owner" });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sessionId: "session_test" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
  });
  it("sanitizes an unavailable session check without claiming expiration", async () => {
    mocks.auth.mockRejectedValue(new Error("private-provider-details"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private-provider-details");
    expect(mocks.auth).toHaveBeenCalledTimes(1);
  });
});
