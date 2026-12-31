import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "../../src/app/account/avatar/route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), configured: vi.fn(), get: vi.fn(), update: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: mocks.auth, getWorkOS: () => ({ userManagement: { getUser: mocks.get, updateUser: mocks.update } }) }));
vi.mock("../../src/lib/config", () => ({ authConfigured: mocks.configured }));
const origin = "https://app.example.test";
const profile = { id: "user_self", name: null, firstName: "Synthetic", lastName: "Developer", metadata: { existing: "preserve" } };
const request = (fields = { source: "word", seed: "Paper Plane" }, extra: Record<string, string> = {}) => new NextRequest(`${origin}/account/avatar`, { method: "POST", headers: { origin, "content-type": "application/x-www-form-urlencoded", "x-account-session": "session_self", ...extra }, body: new URLSearchParams(fields) });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.configured.mockReturnValue(true);
  mocks.auth.mockResolvedValue({ user: { id: "user_self" }, sessionId: "session_self" });
  mocks.get.mockResolvedValue(profile);
  mocks.update.mockResolvedValue(profile);
});

it("denies anonymous profile reads and writes without a provider lookup", async () => {
  mocks.auth.mockResolvedValue({ user: null });
  expect((await GET()).status).toBe(401);
  expect((await POST(request())).status).toBe(401);
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.update).not.toHaveBeenCalled();
});
it("fails closed without configured authentication", async () => {
  mocks.configured.mockReturnValue(false);
  expect((await GET()).status).toBe(503);
  expect((await POST(request())).status).toBe(503);
  expect(mocks.auth).not.toHaveBeenCalled();
});
it("rejects cross-origin writes before authentication", async () => {
  expect((await POST(request(undefined, { origin: "https://elsewhere.example.test" }))).status).toBe(403);
  expect(mocks.auth).not.toHaveBeenCalled();
});
it("rejects a changed session without changing either account", async () => {
  expect((await POST(request(undefined, { "x-account-session": "old_session" }))).status).toBe(409);
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.update).not.toHaveBeenCalled();
});
it.each([{ seed: "Paper Plane", source: "word", userId: "user_other" }, { seed: "x", source: "photo" }, { seed: "x".repeat(129), source: "word" }, { seed: "", source: "word" }])("rejects malformed or identity-bearing payloads", async fields => {
  expect((await POST(request(fields))).status).toBe(400);
  expect(mocks.update).not.toHaveBeenCalled();
});
it("caps streamed request bodies before any profile write", async () => {
  expect((await POST(request({ seed: "x".repeat(9000), source: "word" }))).status).toBe(400);
  expect(mocks.update).not.toHaveBeenCalled();
});
it("returns a name-derived default without exposing unrelated metadata", async () => {
  const response = await GET();
  expect(await response.json()).toEqual({ choice: { source: "full", seed: "Synthetic Developer" }, names: { name: "", firstName: "Synthetic", lastName: "Developer" }, sessionId: "session_self" });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("vary")).toBe("Cookie");
  expect(mocks.get).toHaveBeenCalledWith("user_self");
});
it("saves only a validated choice for the server-derived account and preserves metadata", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith({ userId: "user_self", metadata: { existing: "preserve", reprorelay_avatar_v1: JSON.stringify({ seed: "Paper Plane", source: "word" }) } });
  expect(await response.json()).toEqual({ choice: { seed: "Paper Plane", source: "word" }, sessionId: "session_self" });
});
it("refuses a provider record that does not match the authenticated subject", async () => {
  mocks.get.mockResolvedValue({ ...profile, id: "user_other" });
  expect((await POST(request())).status).toBe(403);
  expect(mocks.update).not.toHaveBeenCalled();
});
it("sanitizes ambiguous provider failures without retrying the write", async () => {
  mocks.update.mockRejectedValue(new Error("synthetic private provider details"));
  const response = await POST(request());
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("private provider details");
  expect(mocks.update).toHaveBeenCalledTimes(1);
});
