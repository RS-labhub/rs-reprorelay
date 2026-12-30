import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createProbeSessionResolver } from "../../src/lib/authorization-verification/auth-server";
import { createProbeConvexTransport } from "../../src/lib/authorization-verification/convex-server";
import { AuthorizationVerification, type ProbeDispatch, type ProbeManifest } from "../../src/lib/authorization-verification/boundary";
import { handleAuthorizationVerification } from "../../src/lib/authorization-verification/http";

vi.mock("server-only", () => ({}));
const authkit = vi.hoisted(() => ({ withAuth: vi.fn() }));
vi.mock("@workos-inc/authkit-nextjs", () => authkit);
const backendUrl = "https://synthetic.convex.cloud";
const clientId = "client_synthetic";
const now = 1_800_000_000_000;
const credential = { backendUrl, accessToken: "synthetic-caller-b" };
const signal = () => new AbortController().signal;
const wire = (body: unknown, status = 200) => Response.json(body, { status });
const success = () => wire({ status: "success", value: [], logLines: ["SYNTHETIC_PRIVATE_LOG"] });
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => { keys = await generateKeyPair("RS256"); });
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network attempt"); })); });
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function token(overrides: JWTPayload = {}): Promise<string> {
  return new SignJWT({ sub: "user_syntheticB", sid: "session-b", auth_time: now / 1000 - 60, iss: `https://api.workos.com/user_management/${clientId}`, exp: now / 1000 + 600, ...overrides }).setProtectedHeader({ alg: "RS256", kid: "synthetic" }).sign(keys.privateKey);
}
async function authFixture(overrides: Record<string, unknown> = {}, claims: JWTPayload = {}) {
  const accessToken = await token(claims);
  const withAuth = vi.fn().mockResolvedValue({ user: { id: "user_syntheticB" }, sessionId: "session-b", accessToken, ...overrides });
  const key = vi.fn(async () => keys.publicKey);
  return { accessToken, withAuth, key, resolve: createProbeSessionResolver(clientId, { withAuth, key, now: () => now }) };
}

describe("unmounted server authentication adapter, synthetic dependencies only", () => {
  it.each([
    { user: null }, { sessionId: undefined }, { accessToken: undefined }, { impersonator: { email: "synthetic" } },
    { user: { id: "user_other" } }, { sessionId: "session-other" },
  ])("refuses missing, impersonated or mismatched sealed session data", async override => {
    const f = await authFixture(override);
    expect(await f.resolve()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([
    { sub: "user_other" }, { sid: "session-other" }, { exp: now / 1000 + 30 }, { exp: undefined },
    { iss: "https://unapproved.example" }, { aud: "client_other" }, { auth_time: undefined },
    { auth_time: now / 1000 + 60 }, { sub_type: "agent" }, { sub_profile: "widget" },
    { iss: "https://api.workos.com/" },
  ])("refuses invalid verified claims without contacting a backend", async claims => {
    const f = await authFixture({}, claims);
    expect(await f.resolve()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects invalid configuration before resolving a session", () => {
    const withAuth = vi.fn();
    expect(() => createProbeSessionResolver("not-a-client", { withAuth })).toThrow("DISABLED");
    expect(withAuth).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("verifies the signature and returns only request-local binding fields", async () => {
    const f = await authFixture({ role: "owner", organizationId: "ignored", email: "private" });
    expect(await f.resolve()).toEqual({ subject: "user_syntheticB", sessionId: "session-b", expiresAt: now + 600_000, accessToken: f.accessToken });
    expect(f.withAuth).toHaveBeenCalledWith(); expect(f.key).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    const wrongKeys = await generateKeyPair("RS256");
    const resolve = createProbeSessionResolver(clientId, { withAuth: f.withAuth, key: async () => wrongKeys.publicKey, now: () => now });
    expect(await resolve()).toBeNull();
  });
  it("supports only the configured legacy audience and current issuer contracts", async () => {
    for (const claims of [{ iss: "https://api.workos.com/", aud: clientId }, { aud: ["another", clientId] }]) {
      const f = await authFixture({}, claims); expect(await f.resolve()).not.toBeNull();
    }
  });
  it("uses documented withAuth with no redirect or HTTP credential arguments", async () => {
    const f = await authFixture(); authkit.withAuth.mockResolvedValue(await f.withAuth());
    const resolve = createProbeSessionResolver(clientId, { key: f.key, now: () => now });
    expect(await resolve()).not.toBeNull(); expect(authkit.withAuth).toHaveBeenCalledWith();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sanitizes provider exceptions and bounds stalled authentication without late restoration", async () => {
    const f = await authFixture();
    const log = vi.spyOn(console, "error");
    const resolve = createProbeSessionResolver(clientId, { withAuth: async () => { throw new Error("SYNTHETIC_PRIVATE_ERROR"); } });
    expect(await resolve()).toBeNull(); expect(log).not.toHaveBeenCalled();
    vi.useFakeTimers();
    let finish!: (value: unknown) => void;
    const stalled = createProbeSessionResolver(clientId, { withAuth: () => new Promise(r => { finish = r; }), key: f.key, now: () => now });
    const pending = stalled(); await vi.advanceTimersByTimeAsync(5001);
    expect(await pending).toBeNull(); finish(await f.withAuth()); await Promise.resolve();
    expect(f.key).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0); expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps different concurrent callers and repeated resolutions separate", async () => {
    const first = await authFixture(); const secondToken = await token({ sub: "user_syntheticA", sid: "session-a" });
    const withAuth = vi.fn().mockResolvedValueOnce(await first.withAuth()).mockResolvedValueOnce({ user: { id: "user_syntheticA" }, sessionId: "session-a", accessToken: secondToken }).mockResolvedValueOnce({ user: null });
    const resolve = createProbeSessionResolver(clientId, { withAuth, key: first.key, now: () => now });
    const [b, a] = await Promise.all([resolve(), resolve()]);
    expect(b?.accessToken).toBe(first.accessToken); expect(a?.accessToken).toBe(secondToken);
    expect(await resolve()).toBeNull(); expect(fetch).not.toHaveBeenCalled();
  });
  it("retrieves only bounded public JWKS from the fixed client endpoint with no cookies or replay", async () => {
    const f = await authFixture();
    const jwk = { ...await exportJWK(keys.publicKey), kid: "synthetic", alg: "RS256", use: "sig" };
    const fakeFetch = vi.fn<typeof fetch>(async () => wire({ keys: [jwk] }));
    const resolve = createProbeSessionResolver(clientId, { withAuth: f.withAuth, fetch: fakeFetch, now: () => now });
    expect(fakeFetch).not.toHaveBeenCalled(); expect(await resolve()).not.toBeNull();
    expect(fakeFetch).toHaveBeenCalledTimes(1);
    expect(fakeFetch.mock.calls[0][0]).toBe(`https://api.workos.com/sso/jwks/${clientId}`);
    expect(fakeFetch.mock.calls[0][1]).toMatchObject({ method: "GET", redirect: "error", credentials: "omit", cache: "no-store" });
    expect(new Headers(fakeFetch.mock.calls[0][1]?.headers).has("authorization")).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([
    () => new Response(null, { status: 302, headers: { location: "https://unapproved.example" } }),
    () => wire({ keys: [], padding: "x".repeat(65_537) }),
    () => wire({ keys: [] }, 503),
  ])("refuses JWKS redirect, size and availability failures without retry", async response => {
    const f = await authFixture(); const fakeFetch = vi.fn(async () => response());
    const resolve = createProbeSessionResolver(clientId, { withAuth: f.withAuth, fetch: fakeFetch, now: () => now });
    expect(await resolve()).toBeNull(); expect(fakeFetch).toHaveBeenCalledTimes(1); expect(fetch).not.toHaveBeenCalled();
  });
  it("enforces the authentication deadline across a stalled JWKS body", async () => {
    const f = await authFixture(); const cancel = vi.fn();
    const fakeFetch = vi.fn(async () => new Response(new ReadableStream({ cancel }), { headers: { "content-type": "application/json" } }));
    const resolve = createProbeSessionResolver(clientId, { withAuth: f.withAuth, fetch: fakeFetch, now: () => now });
    vi.useFakeTimers(); const pending = resolve(); await vi.advanceTimersByTimeAsync(5001);
    expect(await pending).toBeNull(); expect(cancel).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
});

const calls: ProbeDispatch[] = [
  { operation: "teams.mine", args: {} },
  ...(["teams.members", "teams.events", "invitations.list"] as const).map(operation => ({ operation, args: { teamId: "teamX" } })),
  { operation: "teams.setMember", args: { teamId: "teamX", subject: "user_syntheticB", role: "viewer" } },
  { operation: "teams.removeMember", args: { teamId: "teamX", subject: "user_syntheticB" } },
  { operation: "invitations.inspect", args: { token: "a".repeat(64) } },
  { operation: "invitations.revoke", args: { teamId: "teamX", invitationId: "invite1" } },
  { operation: "invitations.accept", args: { token: "a".repeat(64), joinReviewed: true, expected: { invitationId: "invite1", teamId: "teamX", teamName: "Synthetic", role: "viewer", expiresAt: now + 60_000 } } },
];
describe("fixed generated-reference Convex adapter, actual SDK over synthetic fetch", () => {
  it.each([
    { operation: "teams.leave", args: {} }, { operation: "teams.create", args: { name: "fixture" } },
    { operation: "runs.claimNext", args: {} }, { operation: "internal.teams.members", args: {} },
    { operation: "teams.mine", args: { actor: "owner" } }, { operation: "teams.members", args: { teamId: "teamX", sessionId: "forged" } },
    { operation: "invitations.accept", args: { ...calls[8].args, joinReviewed: false } },
  ])("rejects unlisted operations or extra arguments without network", async command => {
    const fakeFetch = vi.fn(); const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    await expect(dispatch(command as ProbeDispatch, credential, signal())).rejects.toThrow("LOCAL_REFUSED");
    expect(fakeFetch).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects backend drift, empty credentials and pre-aborted requests without network", async () => {
    const fakeFetch = vi.fn(); const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    for (const credentials of [{ ...credential, backendUrl: "https://other.convex.cloud" }, { ...credential, accessToken: "" }]) {
      await expect(dispatch(calls[0], credentials, signal())).rejects.toThrow("LOCAL_REFUSED");
    }
    const abort = new AbortController(); abort.abort();
    await expect(dispatch(calls[0], credential, abort.signal)).rejects.toThrow("LOCAL_REFUSED");
    for (const url of ["http://localhost:3210", backendUrl + "/", "https://other.example", "https://user:pass@synthetic.convex.cloud"]) expect(() => createProbeConvexTransport(url)).toThrow();
    expect(fakeFetch).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it.each(calls)("dispatches only $operation with exact arguments and caller credentials", async command => {
    const fakeFetch = vi.fn<typeof fetch>(async () => success());
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    expect(await dispatch(command, credential, signal())).toEqual([]);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
    const [url, init] = fakeFetch.mock.calls[0];
    const kind = ["teams.mine", "teams.members", "teams.events", "invitations.list"].includes(command.operation) ? "query" : "mutation";
    expect(url).toBe(`${backendUrl}/api/${kind}`);
    expect(init).toMatchObject({ method: "POST", redirect: "error", credentials: "omit", cache: "no-store" });
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer " + credential.accessToken);
    expect(JSON.parse(String(init?.body))).toEqual({ path: command.operation.replace(".", ":"), args: [command.args], format: "convex_encoded_json" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not share clients or credentials across concurrent requests and suppresses SDK logs", async () => {
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const seen: string[] = [];
    const fakeFetch = vi.fn<typeof fetch>(async (url, init) => { expect(url).toBe(backendUrl + "/api/query"); seen.push(new Headers(init?.headers).get("authorization")!); return success(); });
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    await Promise.all([dispatch(calls[0], credential, signal()), dispatch(calls[0], { ...credential, accessToken: "synthetic-caller-a" }, signal())]);
    expect(seen).toEqual(["Bearer synthetic-caller-b", "Bearer synthetic-caller-a"]);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
  it("preserves only exact structured application errors from a validated backend envelope", async () => {
    const fakeFetch = vi.fn(async () => wire({ status: "error", errorData: "FORBIDDEN", errorMessage: "SYNTHETIC_PRIVATE_ERROR", logLines: ["private"] }, 560));
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    const error = await dispatch(calls[1], credential, signal()).catch(error => error);
    expect(error).toBeInstanceOf(ConvexError);
    if (!(error instanceof ConvexError)) throw new Error("Expected structured application error");
    expect(error.data).toBe("FORBIDDEN");
    expect(String(error)).not.toContain("SYNTHETIC_PRIVATE_ERROR"); expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
  it.each(["FORBIDDEN", "UNAUTHENTICATED", "INVITATION_UNAVAILABLE", "ALREADY_MEMBER", "LAST_OWNER"])("retains the structured %s code without relying on error text", async code => {
    const fakeFetch = vi.fn(async () => wire({ status: "error", errorData: code, errorMessage: "misleading provider text" }));
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    const error = await dispatch(calls[1], credential, signal()).catch(error => error);
    expect(error).toBeInstanceOf(ConvexError);
    expect(error instanceof ConvexError && error.data).toBe(code);
    expect(String(error)).not.toContain("misleading provider text"); expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    () => wire({ error: "FORBIDDEN" }, 404),
    () => wire({ status: "error", errorMessage: "FORBIDDEN" }, 560),
    () => wire({ status: "error", errorData: { code: "FORBIDDEN" }, errorMessage: "private" }, 560),
    () => wire({ status: "error", errorData: "NOT_FOUND", errorMessage: "private" }, 560),
    () => new Response("FORBIDDEN", { headers: { "content-type": "text/html" } }),
    () => new Response(null, { status: 307, headers: { location: "https://foreign.example" } }),
    () => new Response("{" , { headers: { "content-type": "application/json" } }),
    () => wire({ status: "success", value: [] }, 560),
    () => wire({ status: "success", value: "x".repeat(262_145) }),
    () => { const response = wire({ status: "error", errorData: "FORBIDDEN" }, 560); Object.defineProperty(response, "redirected", { value: true }); return response; },
    () => { const response = wire({ status: "error", errorData: "FORBIDDEN" }, 560); Object.defineProperty(response, "url", { value: "https://other.convex.cloud/api/query" }); return response; },
  ])("never interprets redirects, missing functions or invalid responses as backend denial", async response => {
    const fakeFetch = vi.fn(async () => response());
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    const error = await dispatch(calls[1], credential, signal()).catch(error => error);
    expect(error).toBeInstanceOf(Error); expect(error).not.toBeInstanceOf(ConvexError);
    expect(String(error)).not.toMatch(/private|FORBIDDEN|foreign/); expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
  it("does not trust a ConvexError thrown by the fetch dependency or retry it", async () => {
    const fakeFetch = vi.fn(async () => { throw new ConvexError("FORBIDDEN"); });
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    await expect(dispatch(calls[1], credential, signal())).rejects.not.toBeInstanceOf(ConvexError);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
  it("bounds chunked bytes regardless of Content-Length and cancels oversized bodies", async () => {
    const cancel = vi.fn();
    const fakeFetch = vi.fn(async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(262_145)); }, cancel }), { headers: { "content-type": "application/json", "content-length": "1" } }));
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    await expect(dispatch(calls[0], credential, signal())).rejects.toThrow();
    expect(cancel).toHaveBeenCalledTimes(1); expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
  it("aborts a stalled body on its transport deadline, clears timers and never retries", async () => {
    vi.useFakeTimers(); const cancel = vi.fn();
    const fakeFetch = vi.fn(async () => new Response(new ReadableStream({ cancel }), { headers: { "content-type": "application/json" } }));
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    const pending = dispatch(calls[0], credential, signal()).catch(error => error);
    await vi.advanceTimersByTimeAsync(8001);
    expect(await pending).toBeInstanceOf(Error); expect(cancel).toHaveBeenCalledTimes(1);
    expect(fakeFetch).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("propagates caller abort while refusing a late structured denial", async () => {
    let finish!: (response: Response) => void;
    const fakeFetch = vi.fn(() => new Promise<Response>(r => { finish = r; }));
    const dispatch = createProbeConvexTransport(backendUrl, { fetch: fakeFetch });
    const controller = new AbortController();
    const pending = dispatch(calls[1], credential, controller.signal).catch(error => error);
    controller.abort(); finish(wire({ status: "error", errorData: "FORBIDDEN", errorMessage: "private" }, 560));
    const error = await pending; expect(error).toBeInstanceOf(Error); expect(error).not.toBeInstanceOf(ConvexError);
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
});

function integration(fakeFetch: typeof fetch) {
  const a = { subject: "user_syntheticA", sessionId: "session-a", accessToken: "synthetic-caller-a", expiresAt: now + 700_000 };
  const b = { subject: "user_syntheticB", sessionId: "session-b", accessToken: credential.accessToken, expiresAt: now + 700_000 };
  const manifest: ProbeManifest = { revision: "adapter-fixture", origin: "http://localhost:3000", backendUrl, expiresAt: now + 600_000, actors: { A: a.subject, B: b.subject }, teams: { X: "teamX", Y: "teamY" }, invitations: {}, permissions: ["R", "D"], budgets: { R: 2, D: 1, S: 0, C: 0 }, cases: [
    { id: "outsider", actor: "B", permission: "R", call: { operation: "teams.members", team: "X" }, expected: "FORBIDDEN" },
    { id: "removed", actor: "B", permission: "R", call: { operation: "teams.events", team: "X" }, expected: "FORBIDDEN" },
    { id: "denied-write", actor: "B", permission: "D", call: { operation: "teams.setMember", team: "X", member: "B", role: "viewer" }, expected: "FORBIDDEN" },
  ] };
  const boundary = new AuthorizationVerification({ dispatch: createProbeConvexTransport(backendUrl, { fetch: fakeFetch }), now: () => now });
  boundary.activate(manifest); boundary.enroll(a); boundary.enroll(b);
  const run = (id: string) => boundary.execute(b, id, boundary.prepare(b, id, true).nonce);
  return { boundary, a, b, run };
}
describe("adapters composed with the offline boundary and handler", () => {
  it("dispatches outsider and removed-member probes without a membership or role preflight", async () => {
    const fakeFetch = vi.fn(async () => wire({ status: "error", errorData: "FORBIDDEN", errorMessage: "private" }, 560));
    const f = integration(fakeFetch);
    for (const id of ["outsider", "removed"]) expect(await f.run(id)).toMatchObject({ stage: "backend_application_error", code: "FORBIDDEN", matchesExpectation: true });
    expect(fakeFetch).toHaveBeenCalledTimes(2); expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps an unresponsive fetch reserved after boundary timeout and late completion", async () => {
    vi.useFakeTimers(); let finish!: (response: Response) => void;
    const fakeFetch = vi.fn(() => new Promise<Response>(r => { finish = r; }));
    const f = integration(fakeFetch); const pending = f.run("denied-write");
    await vi.advanceTimersByTimeAsync(10_001);
    expect(await pending).toMatchObject({ stage: "uncertain", reconciliationRequired: true });
    expect(f.boundary.status(f.b)).toMatchObject({ stopped: true, busy: true, spentCases: ["denied-write"] });
    expect(() => f.boundary.resumeAfterOperatorReview()).toThrow("BUSY");
    finish(success()); await vi.advanceTimersByTimeAsync(1);
    expect(f.boundary.status(f.b)).toMatchObject({ stopped: true, busy: false });
    f.boundary.resumeAfterOperatorReview(); expect(() => f.run("denied-write")).toThrow("SPENT");
    expect(fakeFetch).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
  it("withholds late authenticated results after session loss and never replays", async () => {
    let finish!: (response: Response) => void;
    const fakeFetch = vi.fn(() => new Promise<Response>(r => { finish = r; }));
    const f = integration(fakeFetch); const pending = f.run("denied-write"); await Promise.resolve();
    f.boundary.revokeSession(f.b.sessionId); finish(wire({ status: "error", errorData: "FORBIDDEN", errorMessage: "private" }, 560));
    expect(await pending).toMatchObject({ stage: "uncertain", matchesExpectation: false, reconciliationRequired: true });
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
  it("does not initialize authentication or transport through the disabled HTTP handler", async () => {
    const fakeFetch = vi.fn(); const f = integration(fakeFetch); const withAuth = vi.fn();
    const resolve = createProbeSessionResolver(clientId, { withAuth });
    const request = new Request("http://localhost:3000/unmounted", { method: "POST", body: JSON.stringify({ action: "status" }) });
    expect((await handleAuthorizationVerification(request, f.boundary, resolve)).status).toBe(404);
    expect(withAuth).not.toHaveBeenCalled(); expect(fakeFetch).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps a failed real-adapter authentication local and redacted at the HTTP boundary", async () => {
    const fakeFetch = vi.fn(); const f = integration(fakeFetch);
    const withAuth = vi.fn(async () => { throw new Error("SYNTHETIC_PRIVATE_COOKIE_TOKEN_PROVIDER_ERROR"); });
    const resolve = createProbeSessionResolver(clientId, { withAuth });
    const request = new Request("http://localhost:3000/unmounted", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ action: "status" }) });
    const response = await handleAuthorizationVerification(request, f.boundary, resolve, { enabled: true, production: true, singleProcess: true, hosted: false, workersDisabled: true, origin: "http://localhost:3000" });
    expect(response.status).toBe(401); expect(await response.json()).toEqual({ stage: "local_refused", code: "UNAUTHENTICATED" });
    expect(response.headers.get("cache-control")).toBe("private, no-store"); expect(fakeFetch).not.toHaveBeenCalled();
    expect(f.boundary.status(f.b).stopped).toBe(true);
  });
});
