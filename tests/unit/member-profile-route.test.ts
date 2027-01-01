import { beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { NextRequest } from "next/server";
import { POST } from "../../src/app/api/workspace/member-profile/route";

const { query, getUser, session } = vi.hoisted(() => ({ query: vi.fn(), getUser: vi.fn(), session: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: session, getWorkOS: () => ({ userManagement: { getUser } }) }));
vi.mock("convex/browser", () => ({ ConvexHttpClient: class { query = query; } }));
const teamId = "team1", membershipId = "member1";
const request = () => POST(new NextRequest("http://localhost/api/workspace/member-profile", { method: "POST", headers: { origin: "http://localhost", "x-team-id": teamId, "x-membership-id": membershipId } }));
let owner = true, joined = true;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://example.invalid");
  owner = joined = true;
  session.mockResolvedValue({ user: { id: "user_owner" }, accessToken: "synthetic" });
  query.mockImplementation(fn => {
    switch (getFunctionName(fn)) {
      case "teams:members": return [{ _id: membershipId, subject: "user_member", teamId, _creationTime: 100 }, { _id: "me", teamId, role: owner ? "owner" : "admin", subject: "user_owner" }];
      case "teams:mine": return [{ team: { _id: teamId, createdBy: "user_owner" } }];
      case "teams:hasLegacyJoin": return false;
      case "teams:events": return [{ kind: "invitation.accepted", teamId: joined ? teamId : "other", actor: "user_member", entityId: "invite", at: 100, _creationTime: 100.5 }];
      case "invitations:list": return [{ invitationId: "invite", state: "accepted" }];
      default: throw new Error("Unexpected function");
    }
  });
  getUser.mockResolvedValue({ id: "user_member", firstName: "Casey", emailVerified: true, email: "casey@example.test" });
  return () => { vi.unstubAllEnvs(); };
});
it("resolves the original team creator without any event history", async () => {
  query.mockImplementation(fn => {
    switch (getFunctionName(fn)) {
      case "teams:members": return [{ _id: membershipId, teamId, subject: "user_member" }, { teamId, subject: "user_owner", role: "owner" }];
      case "teams:mine": return [{ team: { _id: teamId, createdBy: "user_member" } }];
      default: throw new Error("No history available");
    }
  });
  expect(await (await request()).json()).toEqual({ membershipId, name: "Casey", email: "casey@example.test" });
});
it("rejects a creator from another team and a missing target", async () => {
  joined = false;
  query.mockResolvedValueOnce([{ _id: membershipId, teamId, subject: "user_member" }, { teamId, subject: "user_owner", role: "owner" }])
    .mockResolvedValueOnce([{ team: { _id: "another", createdBy: "user_member" } }]);
  expect((await request()).ok).toBe(false);
  query.mockResolvedValueOnce([{ teamId, subject: "user_owner", role: "owner" }]);
  expect((await request()).ok).toBe(false);
  expect(getUser).not.toHaveBeenCalled();
});
it("does not query a directory for anonymous sessions, nonowners or unconfirmed ID grants", async () => {
  session.mockResolvedValueOnce({});
  expect((await request()).ok).toBe(false);
  owner = false;
  expect((await request()).ok).toBe(false);
  owner = true; joined = false;
  expect((await request()).ok).toBe(false);
  expect(getUser).not.toHaveBeenCalled();
});
it("uses the direct member's confirmation without requiring profile claims or recent events", async () => {
  query.mockImplementation(fn => {
    if (getFunctionName(fn) !== "teams:members") throw new Error("No history available");
    return [{ _id: membershipId, subject: "user_member", teamId, profileConfirmed: true, invitedBy: "user_owner" }, { teamId, subject: "user_owner", role: "owner" }];
  });
  expect(await (await request()).json()).toEqual({ membershipId, name: "Casey", email: "casey@example.test" });
});
it("withholds a pending directory result after owner loss or a provider identity mismatch", async () => {
  getUser.mockResolvedValueOnce({ id: "user_other", firstName: "Wrong" });
  expect((await request()).ok).toBe(false);
  getUser.mockImplementationOnce(() => { owner = false; return { id: "user_member", firstName: "Casey" }; });
  expect((await request()).ok).toBe(false);
});
it("returns only owner-visible profile fields without caching", async () => {
  const response = await request();
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ membershipId, name: "Casey", email: "casey@example.test" });
  expect(getUser).toHaveBeenCalledWith("user_member");
});
it("accepts the original loopback host and port but refuses a different origin", async () => {
  const send = (origin: string) => POST(new NextRequest("http://127.0.0.1:3000/api/workspace/member-profile", { method: "POST", headers: { origin, host: "127.0.0.1:3000", "x-team-id": teamId, "x-membership-id": membershipId } }));
  expect((await send("http://localhost:3000")).ok).toBe(false);
  expect(getUser).not.toHaveBeenCalled();
  expect((await send("http://127.0.0.1:3000")).ok).toBe(true);
});
it("resolves a legacy invitee outside the event window without exposing an unverified email", async () => {
  joined = false;
  const original = query.getMockImplementation()!;
  query.mockImplementation((fn, args) => getFunctionName(fn) === "teams:hasLegacyJoin" ? args.teamId === teamId && args.membershipId === membershipId : original(fn, args));
  getUser.mockResolvedValue({ id: "user_member", firstName: "Casey", lastName: "Example", emailVerified: false, email: "private@example.test" });
  expect(await (await request()).json()).toEqual({ membershipId, name: "Casey Example" });
});
it("does not reuse a prior membership's event even when its wall clock is ahead", async () => {
  const original = query.getMockImplementation()!;
  query.mockImplementation(fn => getFunctionName(fn) === "teams:events" ?
    [{ teamId, actor: "user_member", kind: "invitation.accepted", at: 8000, _creationTime: 99.9 }] : original(fn));
  expect((await request()).ok).toBe(false);
  expect(getUser).not.toHaveBeenCalled();
});
it("resolves a legacy join on the installed backend when the wall clock precedes the database insert", async () => {
  const original = query.getMockImplementation()!;
  query.mockImplementation(fn => {
    if (getFunctionName(fn) === "teams:hasLegacyJoin") throw new Error("Not installed");
    if (getFunctionName(fn) === "teams:events") return [{ teamId, actor: "user_member", kind: "invitation.accepted", at: 90, _creationTime: 100.001 }];
    return original(fn);
  });
  expect(await (await request()).json()).toEqual({ membershipId, name: "Casey", email: "casey@example.test" });
});
it("allows a names-only lookup for a teammate with a recorded join, never returning email", async () => {
  owner = false;
  const read = () => POST(new NextRequest("http://localhost/api/workspace/member-profile", { method: "POST", headers: { origin: "http://localhost", "x-team-id": teamId, "x-membership-id": membershipId, "x-profile-scope": "name" } }));
  expect(await (await read()).json()).toEqual({ membershipId, name: "Casey" });
  joined = false;
  expect((await read()).ok).toBe(false);
  expect(getUser).toHaveBeenCalledTimes(1);
});
