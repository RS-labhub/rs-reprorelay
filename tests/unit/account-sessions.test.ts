import { sealData, unsealData } from "iron-session";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../../src/app/account/sessions/route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), configured: vi.fn(), fetch: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: mocks.auth }));
vi.mock("../../src/lib/config", () => ({ authConfigured: mocks.configured }));
vi.mock("server-only", () => ({}));

const origin = "https://app.example.test";
const password = "synthetic-cookie-password-for-local-tests-only";
const cookieName = "rr-session-verification";
const requestId = "59003ff5-c4e2-423e-8bdb-384b6fdc2c16";
const providerSecret = "synthetic-private-provider-detail";
const session = (id: string, isCurrent = false) => ({
  id, isCurrent, userAgent: "Synthetic browser", currentLocation: null,
  lastActivityAt: "2027-01-01T00:00:00.000Z", state: { tag: "active", expiresAt: "2099-01-01T00:00:00.000Z" },
});
const current = session("session_self", true);
const other = session("session_other");
let sessions: ReturnType<typeof session>[];
let operations: { operation: string; input: Record<string, unknown> }[];
let replies: Record<string, unknown>;

function request(fields: Record<string, string>, options: { cookie?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`${origin}/account/sessions`, {
    method: "POST", headers: {
      origin, "content-type": "application/x-www-form-urlencoded", "x-account-session": "session_self",
      ...(options.cookie ? { cookie: `${cookieName}=${options.cookie}` } : {}), ...options.headers,
    }, body: new URLSearchParams(fields).toString(),
  });
}

function challenge(overrides: Record<string, unknown> = {}) {
  return sealData({ userId: "user_self", sessionId: "session_self", target: "session_other", challengeId: "challenge_synthetic", requestId, expiresAt: Date.now() + 300_000, ...overrides }, { password, ttl: 600 });
}

async function confirm(overrides: Record<string, unknown> = {}, fields: Record<string, string> = {}) {
  return POST(request({ action: "confirm", requestId, code: "123456", ...fields }, { cookie: await challenge(overrides) }));
}

const mutationNames = () => operations.filter(item => item.operation !== "Sessions").map(item => item.operation);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WORKOS_COOKIE_PASSWORD", password);
  vi.stubEnv("NEXT_PUBLIC_WORKOS_REDIRECT_URI", `${origin}/callback`);
  mocks.configured.mockReturnValue(true);
  mocks.auth.mockResolvedValue({ user: { id: "user_self", emailVerified: true }, sessionId: "session_self", accessToken: "synthetic-user-bearer" });
  sessions = [current, other];
  operations = [];
  replies = {};
  mocks.fetch.mockImplementation(async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const operation = body.operationName ?? /(?:query|mutation)\s+(\w+)/.exec(body.query)?.[1];
    operations.push({ operation, input: body.variables?.input ?? {} });
    const defaults: Record<string, unknown> = {
      Sessions: { sessions },
      SendVerificationCode: { sendVerificationCode: { __typename: "VerificationCodeSent", authenticationChallengeId: "challenge_synthetic", expiresAt: new Date(Date.now() + 300_000).toISOString() } },
      VerifyCurrentEmail: { verifyCurrentEmail: { __typename: "CurrentEmailVerified", elevatedAccessToken: "synthetic-elevated-proof", expiresAt: new Date(Date.now() + 300_000).toISOString() } },
      RevokeSession: { revokeSession: { __typename: "SessionRevoked", session: other } },
      RevokeAllSessions: { revokeAllSessions: { __typename: "AllSessionsRevoked", success: true } },
    };
    if (!(operation in defaults)) throw new Error(`Unexpected operation ${operation}`);
    return Response.json({ data: operation in replies ? replies[operation] : defaults[operation] });
  });
  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("email verification before remote session sign-out", () => {
  it("denies anonymous reads and writes before contacting WorkOS", async () => {
    mocks.auth.mockResolvedValue({ user: null });
    expect((await GET()).status).toBe(401);
    expect((await POST(request({ action: "send", target: other.id }))).status).toBe(401);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("fails closed before authenticating when account configuration is unavailable", async () => {
    mocks.configured.mockReturnValue(false);
    expect((await GET()).status).toBe(503);
    expect((await POST(request({ action: "send", target: other.id }))).status).toBe(503);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["https://other.example.test", "null", ""])("rejects an untrusted request origin (%s) before authentication", async untrusted => {
    const response = await POST(request({ action: "send", target: other.id }, { headers: { origin: untrusted } }));
    expect(response.status).toBe(403);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects a missing user bearer rather than minting a privileged provider token", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "user_self" }, sessionId: "session_self" });
    expect((await POST(request({ action: "send", target: other.id }))).status).toBe(403);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("rejects a stale browser session binding before contacting WorkOS", async () => {
    expect((await POST(request({ action: "send", target: other.id }, { headers: { "x-account-session": "session_old" } }))).status).toBe(409);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    { action: "revoke", target: "session_other" },
    { action: "send", target: "session_other", userId: "user_victim" },
    { action: "send", target: "session_other", email: "victim@example.test" },
    { action: "confirm", requestId, code: "" },
    { action: "confirm", requestId, code: "123456", target: "session_victim" },
  ])("rejects unsupported or identity-bearing input without a provider mutation", async fields => {
    expect((await POST(request(fields))).status).toBe(400);
    expect(mutationNames()).toEqual([]);
  });

  it("caps streamed form input before sending email or revoking sessions", async () => {
    expect((await POST(request({ action: "send", target: "x".repeat(9000) }))).status).toBe(400);
    expect(mutationNames()).toEqual([]);
  });

  it.each(["session_self", "session_someone_else"])("does not send a challenge for an unauthorized target (%s)", async target => {
    expect((await POST(request({ action: "send", target }))).status).toBe(409);
    expect(mutationNames()).toEqual([]);
  });

  it("does not send a bulk challenge when there are no other sessions", async () => {
    sessions = [current];
    expect((await POST(request({ action: "send", target: "others" }))).status).toBe(409);
    expect(mutationNames()).toEqual([]);
  });

  it.each([
    { records: [] }, { records: [other] }, { records: [{ ...current, isCurrent: false }, other] },
    { records: [{ ...current, state: { tag: "revoked", expiresAt: current.state.expiresAt } }, other] },
    { records: [{ ...current, state: { tag: "unexpected", expiresAt: current.state.expiresAt } }, other] },
    { records: [{ ...current, state: { tag: "active", expiresAt: "2000-01-01T00:00:00.000Z" } }, other] },
    { records: [{ ...current, id: "session_different" }, other] },
    { records: [current, { ...other, isCurrent: true }] },
  ])("refuses a missing, ended or mismatched provider session despite valid local authentication", async ({ records }) => {
    sessions = records;
    expect((await POST(request({ action: "send", target: other.id }))).status).toBe(401);
    expect(mutationNames()).toEqual([]);
  });

  it("does not treat an already verified account as fresh email proof", async () => {
    expect((await POST(request({ action: "confirm", requestId, code: "123456" }))).status).toBe(409);
    expect(mutationNames()).toEqual([]);
  });

  it.each([
    { userId: "user_other" }, { sessionId: "session_other" },
    { requestId: "a50f94e9-869d-4809-a8b7-289b0c79eb71" }, { expiresAt: 1 },
  ])("rejects a challenge for a different account, session, request or deadline", async overrides => {
    expect((await confirm(overrides)).status).toBe(409);
    expect(mutationNames()).toEqual([]);
  });

  it("rejects a tampered challenge cookie without attempting code verification", async () => {
    const response = await POST(request({ action: "confirm", requestId, code: "123456" }, { cookie: "tampered-cookie" }));
    expect(response.status).toBe(409);
    expect(mutationNames()).toEqual([]);
  });

  it("rechecks target ownership when confirming instead of trusting an older challenge", async () => {
    sessions = [current];
    expect((await confirm()).status).toBe(409);
    expect(mutationNames()).toEqual([]);
  });

  it("cancels the exact pending request without verifying a code or revoking a session", async () => {
    const response = await POST(request({ action: "cancel", requestId }, { cookie: await challenge() }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: "cancelled", sessionId: "session_self" });
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("does not cancel a different pending request", async () => {
    const response = await POST(request({ action: "cancel", requestId: "different_request" }, { cookie: await challenge() }));
    expect(response.status).toBe(409);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("keeps an invalid-code attempt inert and permits a later correct-code attempt", async () => {
    replies.VerifyCurrentEmail = { verifyCurrentEmail: { __typename: "VerificationCodeIncorrect" } };
    const cookie = await challenge();
    const fields = { action: "confirm", requestId, code: "123456" };
    const denied = await POST(request(fields, { cookie }));
    expect(denied.status).toBe(400);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail"]);
    expect(denied.headers.get("set-cookie") ?? "").not.toMatch(/Max-Age=0/i);
    delete replies.VerifyCurrentEmail;
    const accepted = await POST(request(fields, { cookie }));
    expect(accepted.status).toBe(200);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail", "VerifyCurrentEmail", "RevokeSession"]);
  });

  it.each(["VerificationCodeExpired", "VerificationCodePreviouslyUsed", "VerificationTooManyAttempts"])("clears unavailable verification (%s) without revoking or retrying", async typename => {
    replies.VerifyCurrentEmail = { verifyCurrentEmail: { __typename: typename } };
    const response = await confirm();
    expect(response.status).toBe(400);
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail"]);
  });

  it.each([
    { records: [current, other, other] },
    { records: Array.from({ length: 101 }, (_, index) => session(`session_${index}`, index === 0)) },
    { records: [{ ...current, userAgent: undefined }, other] },
  ])("rejects duplicated, oversized or malformed provider session lists without starting verification", async ({ records }) => {
    replies.Sessions = { sessions: records };
    expect((await POST(request({ action: "send", target: other.id }))).status).toBe(503);
    expect(mutationNames()).toEqual([]);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { reply: { verifyCurrentEmail: { __typename: "CurrentEmailVerified", elevatedAccessToken: "", expiresAt: "2099-01-01T00:00:00.000Z" } }, status: 503 },
    { reply: { verifyCurrentEmail: { __typename: "CurrentEmailVerified", elevatedAccessToken: "synthetic-proof", expiresAt: "2000-01-01T00:00:00.000Z" } }, status: 409 },
    { reply: { verifyCurrentEmail: null }, status: 503 },
  ])("does not revoke sessions after malformed or expired WorkOS verification evidence", async ({ reply, status }) => {
    replies.VerifyCurrentEmail = reply;
    const response = await confirm();
    expect(response.status).toBe(status);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail"]);
  });

  it("sanitizes transport failure and never retries a provider call", async () => {
    mocks.fetch.mockRejectedValue(new Error(providerSecret));
    const response = await POST(request({ action: "send", target: other.id }));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(providerSecret);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("sanitizes GraphQL errors without issuing a challenge or revocation", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ errors: [{ message: providerSecret, extensions: { code: "FORBIDDEN" } }] }));
    const response = await POST(request({ action: "send", target: other.id }));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(providerSecret);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects an oversized provider session response before sending a verification email", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: { sessions }, untrustedPadding: `${providerSecret}${"x".repeat(1_048_576)}` }));
    const response = await POST(request({ action: "send", target: other.id }));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(providerSecret);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mutationNames()).toEqual([]);
  });

  it("rejects an oversized successful verification response before revoking any session", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: { sessions } }));
    mocks.fetch.mockResolvedValueOnce(Response.json({
      data: { verifyCurrentEmail: { __typename: "CurrentEmailVerified", elevatedAccessToken: "synthetic-elevated-proof", expiresAt: new Date(Date.now() + 300_000).toISOString() } },
      untrustedPadding: `${providerSecret}${"x".repeat(32_768)}`,
    }));
    const response = await confirm();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toMatch(/synthetic-private-provider-detail|synthetic-elevated-proof/);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mutationNames()).toEqual([]);
    const attemptedOperations = mocks.fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)).operationName);
    expect(attemptedOperations).toEqual(["Sessions", "VerifyCurrentEmail"]);
  });

  it("returns only validated sessions in an uncached account response", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.sessionId).toBe("session_self");
    expect(body.sessions.map((item: { id: string }) => item.id)).toEqual(["session_self", "session_other"]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(JSON.stringify(body)).not.toContain("synthetic-user-bearer");
    expect(mutationNames()).toEqual([]);
  });

  it("accepts the documented WorkOS Issued state for current and other active sessions", async () => {
    sessions = sessions.map(item => ({ ...item, state: { ...item.state, tag: "Issued" } }));
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).sessions.map((item: { id: string }) => item.id)).toEqual(["session_self", "session_other"]);
    expect((await POST(request({ action: "send", target: other.id }))).status).toBe(200);
    expect(mutationNames()).toEqual(["SendVerificationCode"]);
  });

  it("reports WorkOS email quota refusal without issuing a challenge or retrying", async () => {
    replies.SendVerificationCode = { sendVerificationCode: { __typename: "DailyEmailQuotaExceeded" } };
    const response = await POST(request({ action: "send", target: other.id }));
    expect(response.status).toBe(429);
    expect(mutationNames()).toEqual(["SendVerificationCode"]);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.text()).not.toContain("challenge_synthetic");
  });

  it.each([
    { authenticationChallengeId: "", expiresAt: "2099-01-01T00:00:00.000Z" },
    { authenticationChallengeId: "challenge_synthetic", expiresAt: "invalid" },
    { authenticationChallengeId: "challenge_synthetic", expiresAt: "2000-01-01T00:00:00.000Z" },
  ])("never exposes a usable challenge after malformed or expired send acknowledgement", async evidence => {
    replies.SendVerificationCode = { sendVerificationCode: { __typename: "VerificationCodeSent", ...evidence } };
    const response = await POST(request({ action: "send", target: other.id }));
    expect(response.status).toBe(503);
    expect(mutationNames()).toEqual(["SendVerificationCode"]);
    expect(await response.text()).not.toContain("challenge_synthetic");
    expect(response.headers.get("set-cookie") ?? "").not.toMatch(/rr-session-verification=[^;]/);
  });

  it("sends email through WorkOS and seals an exact action challenge without exposing provider proof", async () => {
    const response = await POST(request({ action: "send", target: other.id }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ state: "verification", sessionId: "session_self", requestId: expect.any(String), expiresAt: expect.any(Number) });
    expect(mutationNames()).toEqual(["SendVerificationCode"]);
    const setCookie = response.headers.get("set-cookie")!;
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toMatch(/SameSite=strict/i);
    expect(setCookie).toContain("Path=/account/sessions");
    const sealed = setCookie.match(/rr-session-verification=([^;]+)/)?.[1];
    expect(sealed).toBeTruthy();
    const stored = await unsealData<Record<string, unknown>>(decodeURIComponent(sealed!), { password, ttl: 600 });
    expect(stored).toMatchObject({ userId: "user_self", sessionId: "session_self", target: other.id, challengeId: "challenge_synthetic", requestId: body.requestId, expiresAt: body.expiresAt });
    expect(JSON.stringify(body)).not.toMatch(/challenge_synthetic|synthetic-user-bearer|synthetic-elevated-proof/);
  });

  it("verifies the code before revoking exactly the bound other session and clears the challenge", async () => {
    const response = await confirm();
    expect(response.status).toBe(200);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail", "RevokeSession"]);
    expect(operations.find(item => item.operation === "VerifyCurrentEmail")?.input).toEqual({ code: "123456", authenticationChallengeId: "challenge_synthetic" });
    expect(operations.find(item => item.operation === "RevokeSession")?.input).toEqual({ sessionId: "session_other" });
    expect(await response.json()).toEqual({ state: "complete", sessionId: "session_self" });
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
  });

  it("keeps the server-derived current session when verified bulk sign-out succeeds", async () => {
    const response = await confirm({ target: "others" });
    expect(response.status).toBe(200);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail", "RevokeAllSessions"]);
    expect(operations.find(item => item.operation === "RevokeAllSessions")?.input).toEqual({ currentSessionId: "session_self" });
    expect(await response.json()).toEqual({ state: "complete", sessionId: "session_self" });
  });

  it("does not claim bulk completion when WorkOS returns an unsuccessful acknowledgement", async () => {
    replies.RevokeAllSessions = { revokeAllSessions: { __typename: "AllSessionsRevoked", success: false } };
    const response = await confirm({ target: "others" });
    expect(response.status).toBe(503);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail", "RevokeAllSessions"]);
    expect(await response.text()).not.toContain("synthetic-elevated-proof");
  });

  it("does not claim completion when WorkOS acknowledges a different revoked session", async () => {
    replies.RevokeSession = { revokeSession: { __typename: "SessionRevoked", session: { id: "session_wrong" } } };
    const response = await confirm();
    expect(response.status).toBe(503);
    expect(mutationNames()).toEqual(["VerifyCurrentEmail", "RevokeSession"]);
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
  });
});
