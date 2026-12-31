import { NextRequest } from "next/server";
import { sealData, unsealData } from "iron-session";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../../src/app/auth/start/route";
import { GET as resetLink } from "../../src/app/auth/reset/route";

vi.mock("@/lib/config", async () => import("../../src/lib/config"));
vi.mock("@/lib/account-origin", async () => import("../../src/lib/account-origin"));
vi.mock("@/lib/account-challenge", async () => import("../../src/lib/account-challenge"));

const mocks = vi.hoisted(() => ({
  session: vi.fn(), save: vi.fn(), signIn: vi.fn(), signUp: vi.fn(),
  authorize: vi.fn(), password: vi.fn(), create: vi.fn(), verify: vi.fn(),
  totp: vi.fn(), factor: vi.fn(), magic: vi.fn(), sendMagic: vi.fn(),
  reset: vi.fn(), resend: vi.fn(), resetPassword: vi.fn(),
}));
vi.mock("@workos-inc/authkit-nextjs", () => ({
  withAuth: mocks.session, saveSession: mocks.save,
  getSignInUrl: mocks.signIn, getSignUpUrl: mocks.signUp,
  getWorkOS: () => ({
    userManagement: {
      getAuthorizationUrl: mocks.authorize, authenticateWithPassword: mocks.password,
      createUser: mocks.create, authenticateWithEmailVerification: mocks.verify,
      authenticateWithTotp: mocks.totp, authenticateWithMagicAuth: mocks.magic,
      createMagicAuth: mocks.sendMagic, createPasswordReset: mocks.reset,
      sendVerificationEmail: mocks.resend, resetPassword: mocks.resetPassword,
    },
    multiFactorAuth: { challengeFactor: mocks.factor },
  }),
}));

const origin = "https://app.example.test";
const password = "synthetic-cookie-password-for-local-tests-only";
const cookieName = "rr-email-challenge";
const authentication = { user: { id: "user_test" }, accessToken: "synthetic-access", refreshToken: "synthetic-refresh" };
const send = (method: string, fields: Record<string, string> = {}, options: { mode?: string; join?: boolean; origin?: string | null; cookie?: string; headers?: Record<string, string> } = {}) => POST(new NextRequest(
  `${origin}/auth/start?mode=${options.mode ?? "sign-in"}&method=${method}${options.join ? "&from=join" : ""}`,
  { method: "POST", headers: {
    ...(options.origin === null ? {} : { origin: options.origin ?? origin }),
    "content-type": "application/x-www-form-urlencoded",
    ...(options.cookie ? { cookie: `${cookieName}=${options.cookie}` } : {}), ...options.headers,
  }, body: new URLSearchParams(fields).toString() },
));
const credentials = { email: "person@example.test", password: "synthetic-test-password" };
const challenge = (overrides: Record<string, unknown> = {}) => sealData({
  step: "verify", mode: "sign-in", joining: false, email: credentials.email,
  pending: "synthetic-pending", userId: "user_test", expiresAt: Date.now() + 600_000,
  resendAfter: Date.now() - 1, ...overrides,
}, { password, ttl: 600 });
const pending = (code: string, extra = {}) => ({ rawData: { code, pending_authentication_token: "synthetic-pending", user_id: "user_test", ...extra } });
const readCookie = async (response: Response) => {
  const sealed = response.headers.get("set-cookie")?.match(/rr-email-challenge=([^;]+)/)?.[1];
  expect(sealed).toBeTruthy();
  return unsealData<Record<string, unknown>>(decodeURIComponent(sealed!), { password, ttl: 600 });
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WORKOS_CLIENT_ID", "client_synthetic");
  vi.stubEnv("WORKOS_API_KEY", "synthetic-api-key");
  vi.stubEnv("WORKOS_COOKIE_PASSWORD", password);
  vi.stubEnv("NEXT_PUBLIC_WORKOS_REDIRECT_URI", `${origin}/callback`);
  mocks.session.mockResolvedValue({ user: null });
  mocks.password.mockResolvedValue(authentication);
  mocks.verify.mockResolvedValue(authentication);
  mocks.magic.mockResolvedValue(authentication);
  mocks.totp.mockResolvedValue(authentication);
  mocks.factor.mockResolvedValue({ id: "challenge_test" });
  mocks.reset.mockResolvedValue({});
  mocks.authorize.mockReturnValue("https://api.workos.com/user_management/authorize?provider=synthetic");
  const start = `${origin}/callback?state=synthetic-sealed-state&code_challenge=synthetic-challenge&code_challenge_method=S256`;
  mocks.signIn.mockResolvedValue(start);
  mocks.signUp.mockResolvedValue(start);
});
afterEach(() => vi.unstubAllEnvs());

describe("account authentication boundary", () => {
  it.each([null, "null", "https://other.example.test"])("rejects an untrusted origin (%s) before any session or provider call", async value => {
    expect((await send("email", credentials, { origin: value })).status).toBe(403);
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.password).not.toHaveBeenCalled();
  });
  it("refuses unsupported actions before reading credentials or starting authentication", async () => {
    expect((await send("delete-account", credentials)).status).toBe(400);
    expect((await send("email", credentials, { mode: "owner" })).status).toBe(400);
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it("fails closed without configuration and uses a fixed recovery destination", async () => {
    vi.stubEnv("WORKOS_API_KEY", "");
    const response = await send("email", credentials, { join: true });
    expect(response.headers.get("location")).toBe("/sign-in?error=start&from=join");
    expect(mocks.password).not.toHaveBeenCalled();
  });
  it("changes to the configured origin without relaying credentials", async () => {
    vi.stubEnv("NEXT_PUBLIC_WORKOS_REDIRECT_URI", "https://canonical.example.test/callback");
    const response = await send("email", credentials, { join: true });
    expect(response.headers.get("location")).toBe("https://canonical.example.test/sign-in?host=changed&from=join");
    expect(mocks.password).not.toHaveBeenCalled();
  });
  it("does not create users or replace a session when already authenticated", async () => {
    mocks.session.mockResolvedValue({ user: authentication.user });
    expect((await send("email", credentials, { mode: "sign-up", join: true })).headers.get("location")).toBe("/join");
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it.each<Record<string, string>>([
    { "content-type": "application/json" },
    { "content-length": "9000" },
  ])("rejects invalid form transport before contacting WorkOS (%j)", async headers => {
    await send("email", credentials, { headers });
    expect(mocks.password).not.toHaveBeenCalled();
  });
  it("bounds actual body bytes even when content length is absent", async () => {
    await send("email", { ...credentials, padding: "x".repeat(9000) });
    expect(mocks.password).not.toHaveBeenCalled();
  });
  it("ignores client identity and role claims and returns only to the fixed invitation destination", async () => {
    const response = await send("email", { ...credentials, teamId: "other", role: "owner", userId: "other", returnTo: "https://other.example.test" }, { join: true });
    expect(mocks.password).toHaveBeenCalledExactlyOnceWith(credentials);
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(authentication, expect.any(NextRequest));
    expect(response.headers.get("location")).toBe("/join");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });
  it("creates only the supplied personal identity before password authentication", async () => {
    const response = await send("email", { ...credentials, name: "  Taylor  Example Person  " }, { mode: "sign-up" });
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith({ ...credentials, firstName: "Taylor", lastName: "Example Person" });
    expect(mocks.password).toHaveBeenCalledExactlyOnceWith(credentials);
    expect(response.headers.get("location")).toBe("/app");
  });
  it("does not turn a failed registration into a login or expose provider errors", async () => {
    mocks.create.mockRejectedValue(new Error("private-provider-details"));
    const response = await send("email", { ...credentials, name: "Taylor" }, { mode: "sign-up" });
    expect(response.headers.get("location")).toBe("/sign-up?error=credentials");
    expect(mocks.password).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain("private-provider-details");
  });
  it("does not repeat password authentication if session persistence fails", async () => {
    mocks.save.mockRejectedValue(new Error("private-session-error"));
    const response = await send("email", credentials);
    expect(response.headers.get("location")).toBe("/sign-in?error=credentials");
    expect(mocks.password).toHaveBeenCalledTimes(1);
  });
  it.each([["google", "GoogleOAuth", "sign-in"], ["github", "GitHubOAuth", "sign-up"]])("starts direct %s with AuthKit's original state and PKCE", async (method, provider, mode) => {
    const response = await send(method, {}, { mode, join: true });
    expect(mode === "sign-up" ? mocks.signUp : mocks.signIn).toHaveBeenCalledExactlyOnceWith({ redirectUri: `${origin}/callback`, returnTo: "/join" });
    expect(mocks.authorize).toHaveBeenCalledExactlyOnceWith({ provider, redirectUri: `${origin}/callback`, state: "synthetic-sealed-state", codeChallenge: "synthetic-challenge", codeChallengeMethod: "S256" });
    expect(response.status).toBe(303);
    expect(mocks.password).not.toHaveBeenCalled();
  });
  it("refuses an OAuth start missing its PKCE state", async () => {
    mocks.signIn.mockResolvedValue(`${origin}/callback?state=synthetic`);
    expect((await send("google")).headers.get("location")).toBe("/sign-in?error=start");
    expect(mocks.authorize).not.toHaveBeenCalled();
  });
});

describe("server-bound email and MFA challenges", () => {
  it("seals verification state in a private, expiring cookie without starting a session", async () => {
    mocks.password.mockRejectedValue(pending("email_verification_required"));
    const response = await send("email", credentials, { join: true });
    expect(response.headers.get("location")).toBe("/sign-in?step=verify&from=join");
    const saved = await readCookie(response);
    expect(saved).toMatchObject({ step: "verify", joining: true, pending: "synthetic-pending", userId: "user_test" });
    expect(saved.expiresAt).toBeGreaterThan(Date.now());
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("set-cookie")).toMatch(/Secure/i);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=Lax/i);
    expect(response.headers.get("set-cookie")).not.toContain(credentials.email);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("authenticates only with the sealed pending token, never a posted identity or token", async () => {
    const response = await send("verify", { code: "123456", pending: "other", userId: "other" }, { cookie: await challenge() });
    expect(mocks.verify).toHaveBeenCalledExactlyOnceWith({ pendingAuthenticationToken: "synthetic-pending", code: "123456" });
    expect(response.headers.get("location")).toBe("/app");
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
  it.each(["expired", "tampered", "mode", "invitation", "step"])("refuses %s challenge state before authentication", async kind => {
    const value = kind === "tampered" ? "invalid-seal" : await challenge({
      ...(kind === "expired" ? { expiresAt: Date.now() - 1 } : {}),
      ...(kind === "mode" ? { mode: "sign-up" } : {}),
      ...(kind === "invitation" ? { joining: true } : {}),
      ...(kind === "step" ? { step: "magic" } : {}),
    });
    expect((await send("verify", { code: "123456" }, { cookie: value })).headers.get("location")).toBe("/sign-in?error=expired");
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("keeps invalid code recovery local without creating a session", async () => {
    const cookie = await challenge();
    await send("verify", { code: "abc123" }, { cookie });
    expect(mocks.verify).not.toHaveBeenCalled();
    mocks.verify.mockRejectedValue(new Error("private-verification-error"));
    expect((await send("verify", { code: "123456" }, { cookie })).headers.get("location")).toBe("/sign-in?step=verify&error=code");
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("uses the enrolled TOTP factor supplied by WorkOS and binds its challenge", async () => {
    mocks.password.mockRejectedValue(pending("mfa_challenge", { authentication_factors: [{ id: "factor_test", type: "totp" }] }));
    const response = await send("email", credentials);
    expect(mocks.factor).toHaveBeenCalledExactlyOnceWith({ authenticationFactorId: "factor_test" });
    expect(await readCookie(response)).toMatchObject({ step: "totp", pending: "synthetic-pending", challengeId: "challenge_test" });
    await send("totp", { code: "123456", challengeId: "other" }, { cookie: await challenge({ step: "totp", challengeId: "challenge_test" }) });
    expect(mocks.totp).toHaveBeenCalledExactlyOnceWith({ pendingAuthenticationToken: "synthetic-pending", authenticationChallengeId: "challenge_test", code: "123456" });
  });
  it("never grants a session for unsupported MFA factors or requirements", async () => {
    mocks.password.mockRejectedValue(pending("mfa_challenge", { authentication_factors: [{ id: "other", type: "sms" }] }));
    expect((await send("email", credentials)).headers.get("location")).toBe("/sign-in?error=credentials");
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("sends and consumes a Magic Auth code against the original email", async () => {
    const response = await send("send-code", { email: credentials.email });
    expect(mocks.sendMagic).toHaveBeenCalledExactlyOnceWith({ email: credentials.email });
    expect(await readCookie(response)).toMatchObject({ step: "magic", email: credentials.email });
    await send("magic", { code: "123456", email: "other@example.test" }, { cookie: await challenge({ step: "magic" }) });
    expect(mocks.magic).toHaveBeenCalledExactlyOnceWith({ email: credentials.email, code: "123456" });
  });
  it("resends verification only to the provider-bound user and keeps the original deadline", async () => {
    const expiresAt = Date.now() + 300_000;
    const response = await send("resend", { userId: "other", email: "other@example.test" }, { cookie: await challenge({ expiresAt }) });
    expect(mocks.resend).toHaveBeenCalledExactlyOnceWith({ userId: "user_test" });
    expect(response.headers.get("location")).toBe("/sign-in?step=verify&resent=1");
    expect((await readCookie(response)).expiresAt).toBe(expiresAt);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("does not resend during the cooldown or without a valid challenge", async () => {
    await send("resend", {}, { cookie: await challenge({ resendAfter: Date.now() + 60_000 }) });
    await send("resend");
    await send("resend", {}, { cookie: await challenge({ expiresAt: Date.now() - 1 }) });
    expect(mocks.resend).not.toHaveBeenCalled();
    expect(mocks.sendMagic).not.toHaveBeenCalled();
  });
  it("returns the same reset acknowledgement for eligible, absent or unavailable accounts", async () => {
    const first = await send("reset", { email: credentials.email });
    mocks.reset.mockRejectedValue(new Error("private-reset-error"));
    const second = await send("reset", { email: "absent@example.test" });
    expect(first.headers.get("location")).toBe("/sign-in?reset=sent");
    expect(second.headers.get("location")).toBe(first.headers.get("location"));
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe("password-reset return", () => {
  const open = (query: string, host = origin) => resetLink(new NextRequest(`${host}/auth/reset?${query}`));
  it("exchanges the email token for an HttpOnly challenge and a clean URL without a provider call", async () => {
    const response = await open("token=synthetic-reset-token&returnTo=https://other.example.test");
    expect(response.headers.get("location")).toBe("/sign-in?step=password");
    expect(await readCookie(response)).toMatchObject({ step: "password", token: "synthetic-reset-token", mode: "sign-in", joining: false });
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("set-cookie")).not.toContain("synthetic-reset-token");
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });
  it.each(["", "token=", "token=a&token=b", `token=${"x".repeat(2001)}`])("rejects malformed reset links without creating a challenge", async query => {
    const response = await open(query);
    expect(response.headers.get("location")).toBe("/sign-in?error=expired");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
  it("does not put a reset token on an unexpected host", async () => {
    const response = await open("token=synthetic-reset-token", "https://other.example.test");
    expect(response.headers.get("location")).toBe(`${origin}/sign-in?error=expired`);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
  it("consumes only a sealed token, clears it and asks for a fresh sign-in", async () => {
    const response = await send("password", { password: credentials.password, confirmPassword: credentials.password, token: "other" }, { cookie: await challenge({ step: "password", token: "synthetic-reset-token" }) });
    expect(mocks.resetPassword).toHaveBeenCalledExactlyOnceWith({ token: "synthetic-reset-token", newPassword: credentials.password });
    expect(response.headers.get("location")).toBe("/sign-in?reset=complete");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("rejects missing, expired and mismatched confirmation before resetting a password", async () => {
    const fields = { password: credentials.password, confirmPassword: credentials.password };
    await send("password", fields);
    await send("password", fields, { cookie: await challenge({ step: "password", token: "synthetic-reset-token", expiresAt: Date.now() - 1 }) });
    const mismatch = await send("password", { ...fields, confirmPassword: "different" }, { cookie: await challenge({ step: "password", token: "synthetic-reset-token" }) });
    expect(mismatch.headers.get("location")).toBe("/sign-in?step=password&error=confirmation");
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });
  it("sanitizes a rejected reset without creating a session or retrying it", async () => {
    mocks.resetPassword.mockRejectedValue(new Error("private-reset-details"));
    const response = await send("password", { password: credentials.password, confirmPassword: credentials.password }, { cookie: await challenge({ step: "password", token: "synthetic-reset-token" }) });
    expect(response.headers.get("location")).toBe("/sign-in?step=password&error=reset");
    expect(mocks.resetPassword).toHaveBeenCalledTimes(1);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
