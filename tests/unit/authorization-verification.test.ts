import { ConvexError } from "convex/values";
import { describe, expect, it, vi } from "vitest";
import { AuthorizationVerification, type ProbeManifest, type VerifiedProbeSession } from "../../src/lib/authorization-verification/boundary";
import { handleAuthorizationVerification } from "../../src/lib/authorization-verification/http";

const origin = "http://localhost:3000";
const backendUrl = "https://synthetic.convex.cloud";
const a: VerifiedProbeSession = { subject: "user_syntheticA", sessionId: "session-fixture-a", expiresAt: 700_000, accessToken: "synthetic-private-a" };
const b: VerifiedProbeSession = { subject: "user_syntheticB", sessionId: "session-fixture-b", expiresAt: 700_000, accessToken: "synthetic-private-b" };
function manifest(): ProbeManifest {
  return {
    revision: "fixture-1", origin, backendUrl, expiresAt: 600_000,
    actors: { A: a.subject, B: b.subject }, teams: { X: "teamX", Y: "teamY" }, invitations: { invite: { id: "invite1", team: "X" } },
    permissions: ["R", "D"], budgets: { R: 8, D: 4, S: 0, C: 0 },
    cases: [
      { id: "member-read", actor: "B", permission: "R", call: { operation: "teams.members", team: "X" }, expected: "success" },
      { id: "foreign-read", actor: "B", permission: "R", call: { operation: "teams.members", team: "Y" }, expected: "FORBIDDEN" },
      { id: "denied-write", actor: "B", permission: "D", call: { operation: "teams.setMember", team: "X", member: "B", role: "developer" }, expected: "FORBIDDEN" },
    ],
  };
}
function fixture(input = manifest()) {
  let now = 1_000;
  const dispatch = vi.fn().mockResolvedValue([]);
  const boundary = new AuthorizationVerification({ dispatch, now: () => now });
  const activate = () => boundary.activate(input);
  const enroll = () => { boundary.enroll(a); boundary.enroll(b); };
  return { boundary, dispatch, activate, enroll, advance: (ms: number) => { now += ms; } };
}
async function execute(f: ReturnType<typeof fixture>, caseId = "member-read", session = b) {
  const prepared = f.boundary.prepare(session, caseId, true);
  return f.boundary.execute(session, caseId, prepared.nonce);
}
function request(body: unknown = { action: "status" }, headers: Record<string, string> = {}, url = origin + "/unmounted") {
  return new Request(url, { method: "POST", headers: { host: "localhost:3000", origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}
const configuration = { enabled: true, production: true, singleProcess: true, hosted: false, workersDisabled: true, origin };

describe("authorization verification boundary, synthetic transport only", () => {
  it("is disabled without explicit operator activation", () => {
    const f = fixture();
    expect(() => f.boundary.enroll(a)).toThrow("DISABLED");
    expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("rejects duplicate identities, unknown fields, unsafe commands and scopes before activation", () => {
    const invalid = [
      { ...manifest(), actors: { A: a.subject, B: a.subject } },
      { ...manifest(), backendUrl: "http://localhost:3210" },
      { ...manifest(), actor: "owner" },
      { ...manifest(), cases: [{ ...manifest().cases[0], call: { operation: "runs.claimNext", team: "X" } }] },
      { ...manifest(), cases: [{ ...manifest().cases[2], call: { operation: "teams.setMember", team: "X", member: "B", role: "owner" } }] },
    ];
    for (const value of invalid) {
      const f = fixture();
      expect(() => f.boundary.activate(value)).toThrow();
      expect(f.dispatch).not.toHaveBeenCalled();
    }
  });
  it("separates read, denied-write, setup and cleanup approval", () => {
    for (const permission of ["S", "C"] as const) {
      const value = manifest();
      value.cases = [{ id: "setup", actor: "A", permission, call: { operation: "teams.removeMember", team: "X", member: "B" }, expected: "success" }];
      expect(() => fixture(value).activate()).toThrow();
    }
    const value = manifest();
    value.permissions = ["R"];
    expect(() => fixture(value).activate()).toThrow();
  });
  it("requires two enrolled genuine subjects, unchanged session binding and explicit review", () => {
    const f = fixture(); f.activate(); f.boundary.enroll(a);
    expect(() => f.boundary.prepare(b, "member-read", true)).toThrow();
    f.boundary.enroll(b);
    expect(() => f.boundary.prepare(b, "member-read", false)).toThrow();
    expect(() => f.boundary.prepare(a, "member-read", true)).toThrow();
    expect(() => f.boundary.prepare({ ...b, sessionId: "other-session" }, "member-read", true)).toThrow();
    expect(() => f.boundary.prepare({ ...b, expiresAt: 999 }, "member-read", true)).toThrow();
    expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("does not short-circuit an outsider locally and forwards only the fixed call and current actor credential", async () => {
    const f = fixture(); f.activate(); f.enroll();
    f.dispatch.mockRejectedValue(new ConvexError("FORBIDDEN"));
    const result = await execute(f, "foreign-read");
    expect(result).toMatchObject({ stage: "backend_application_error", code: "FORBIDDEN", matchesExpectation: true });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    expect(f.dispatch.mock.calls[0][0]).toEqual({ operation: "teams.members", args: { teamId: "teamY" } });
    expect(f.dispatch.mock.calls[0][1]).toMatchObject({ backendUrl, accessToken: b.accessToken });
    expect(JSON.stringify(result)).not.toContain(b.accessToken);
    expect(JSON.stringify(result)).not.toContain(b.subject);
  });
  it("sanitizes successful records into alias-only summaries", async () => {
    const f = fixture(); f.activate(); f.enroll();
    f.dispatch.mockResolvedValue([{ teamId: "teamX", subject: a.subject, role: "owner", secret: "never-return" }]);
    const result = await execute(f);
    expect(result).toMatchObject({ stage: "backend_success", summary: { count: 1, members: [{ actor: "A", role: "owner" }] } });
    expect(JSON.stringify(result)).not.toMatch(/never-return|teamX|user_synthetic|private/);
  });
  it("withholds unexpected foreign records and stops, even on a supposed positive read", async () => {
    const f = fixture(); f.activate(); f.enroll();
    f.dispatch.mockResolvedValue([{ teamId: "teamY", subject: "user_foreign", role: "owner", secret: "private" }]);
    const result = await execute(f);
    expect(result).toMatchObject({ stage: "uncertain", matchesExpectation: false });
    expect(JSON.stringify(result)).not.toMatch(/teamY|user_foreign|private/);
    expect(() => f.boundary.prepare(b, "denied-write", true)).toThrow("RECONCILE_REQUIRED");
  });
  it.each([new Error("FORBIDDEN synthetic-private"), { data: "FORBIDDEN" }, new ConvexError("NOT_FOUND")])("does not convert generic or wrong errors into a passing authorization denial", async (error) => {
    const f = fixture(); f.activate(); f.enroll(); f.dispatch.mockRejectedValue(error);
    const result = await execute(f, "foreign-read");
    expect(result.matchesExpectation).toBe(false);
    expect(JSON.stringify(result)).not.toContain("synthetic-private");
  });
  it("reserves synchronously, rejects duplicates and never rearms a spent case after review", async () => {
    const f = fixture(); f.activate(); f.enroll();
    let finish!: (value: unknown) => void;
    f.dispatch.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const prepared = f.boundary.prepare(b, "member-read", true);
    const first = f.boundary.execute(b, "member-read", prepared.nonce);
    await expect(f.boundary.execute(b, "member-read", prepared.nonce)).rejects.toThrow();
    expect(() => f.boundary.prepare(b, "foreign-read", true)).toThrow();
    finish([]); await first;
    f.boundary.resumeAfterOperatorReview();
    expect(() => f.boundary.prepare(b, "member-read", true)).toThrow();
    expect(f.dispatch).toHaveBeenCalledTimes(1);
  });
  it("a denied write requires reconciliation even with the expected structured error", async () => {
    const f = fixture(); f.activate(); f.enroll(); f.dispatch.mockRejectedValue(new ConvexError("FORBIDDEN"));
    expect(await execute(f, "denied-write")).toMatchObject({ matchesExpectation: true, reconciliationRequired: true });
    expect(() => f.boundary.prepare(b, "member-read", true)).toThrow("RECONCILE_REQUIRED");
  });
  it("unexpected negative-write success stops without automatic rollback", async () => {
    const f = fixture(); f.activate(); f.enroll(); f.dispatch.mockResolvedValue(null);
    expect(await execute(f, "denied-write")).toMatchObject({ stage: "backend_success", matchesExpectation: false, reconciliationRequired: true });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
  });
  it("invalidates preparation on role-context review, expiry and activation replacement without replay", async () => {
    const f = fixture(); f.activate(); f.enroll();
    const prepared = f.boundary.prepare(b, "member-read", true);
    f.boundary.invalidateReviews();
    await expect(f.boundary.execute(b, "member-read", prepared.nonce)).rejects.toThrow();
    const renewed = f.boundary.prepare(b, "member-read", true);
    f.advance(600_000);
    await expect(f.boundary.execute(b, "member-read", renewed.nonce)).rejects.toThrow();
    expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("sign-out revokes the session and prevents late responses from restoring it", async () => {
    const f = fixture(); f.activate(); f.enroll();
    let finish!: (value: unknown) => void;
    f.dispatch.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const pending = execute(f);
    await Promise.resolve();
    f.boundary.revokeSession(b.sessionId);
    finish([]);
    expect(await pending).toMatchObject({ stage: "uncertain", matchesExpectation: false });
    expect(() => f.boundary.enroll(b)).toThrow();
    expect(f.dispatch).toHaveBeenCalledTimes(1);
  });
  it("times out without replay, retaining uncertainty after late completion", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(); f.activate(); f.enroll();
      let finish!: (value: unknown) => void;
      f.dispatch.mockReturnValue(new Promise(resolve => { finish = resolve; }));
      const pending = execute(f, "denied-write");
      await vi.advanceTimersByTimeAsync(10_001);
      expect(await pending).toMatchObject({ stage: "uncertain", reconciliationRequired: true });
      expect(() => f.boundary.resumeAfterOperatorReview()).toThrow();
      finish(null); await Promise.resolve(); await Promise.resolve();
      expect(f.boundary.status(b).stopped).toBe(true);
      expect(f.dispatch).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it("clones the manifest, keeps fixed arguments and rejects a stolen preparation nonce", async () => {
    const input = manifest();
    const f = fixture(input); f.activate(); f.enroll();
    const prepared = f.boundary.prepare(b, "foreign-read", true);
    input.teams.Y = "forged-team";
    await expect(f.boundary.execute(a, "foreign-read", prepared.nonce)).rejects.toThrow();
    f.dispatch.mockRejectedValue(new ConvexError("FORBIDDEN"));
    await f.boundary.execute(b, "foreign-read", prepared.nonce);
    expect(f.dispatch.mock.calls[0][0]).toEqual({ operation: "teams.members", args: { teamId: "teamY" } });
  });
  it("prevents a revoked session from dispatching even in the reservation microtask gap", async () => {
    const f = fixture(); f.activate(); f.enroll();
    const pending = execute(f);
    f.boundary.revokeSession(b.sessionId);
    expect(await pending).toMatchObject({ stage: "uncertain", matchesExpectation: false });
    expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("cannot reactivate a consumed manifest revision or exceed category budgets", () => {
    const f = fixture(); f.activate(); f.boundary.deactivate();
    expect(() => f.activate()).toThrow();
    const input = manifest(); input.budgets.D = 0;
    expect(() => fixture(input).activate()).toThrow();
  });
  it("does not enroll the same verified session ID as two identities", () => {
    const f = fixture(); f.activate(); f.boundary.enroll(a);
    expect(() => f.boundary.enroll({ ...b, sessionId: a.sessionId })).toThrow();
  });
  it("forwards exact separately supplied invitation material and reviewed snapshot without returning it", async () => {
    const input = manifest();
    input.cases = [{ id: "stale-accept", actor: "B", permission: "D", call: { operation: "invitations.accept", invitation: "invite", review: { teamName: "Synthetic private name", role: "viewer", expiresAt: 90_000 } }, expected: "INVITATION_UNAVAILABLE" }];
    const f = fixture(input);
    const token = "a".repeat(64);
    f.boundary.activate(input, { invite: token }); f.enroll();
    f.dispatch.mockRejectedValue(new ConvexError("INVITATION_UNAVAILABLE"));
    const result = await execute(f, "stale-accept");
    expect(f.dispatch.mock.calls[0][0]).toEqual({ operation: "invitations.accept", args: { token, expected: { invitationId: "invite1", teamId: "teamX", teamName: "Synthetic private name", role: "viewer", expiresAt: 90_000 }, joinReviewed: true } });
    expect(result).toMatchObject({ stage: "backend_application_error", code: "INVITATION_UNAVAILABLE", reconciliationRequired: true });
    expect(JSON.stringify(result)).not.toMatch(/Synthetic private name|invite1|teamX/);
    expect(JSON.stringify(result)).not.toContain(token);
  });
  it("permits mutation-shaped inspection under R only and reduces its snapshot", async () => {
    const input = manifest(); input.permissions = ["R"];
    input.cases = [{ id: "inspect", actor: "B", permission: "R", call: { operation: "invitations.inspect", invitation: "invite" }, expected: "success" }];
    const f = fixture(input); f.boundary.activate(input, { invite: "b".repeat(64) }); f.enroll();
    f.dispatch.mockResolvedValue({ invitationId: "invite1", teamId: "teamX", teamName: "Private fixture", role: "viewer", expiresAt: 900_000 });
    expect(await execute(f, "inspect")).toMatchObject({ summary: { invitation: "invite", role: "viewer", expiresAt: 900_000 }, reconciliationRequired: false });
    const wrong = { ...input, cases: [{ ...input.cases[0], permission: "D" }] };
    expect(() => new AuthorizationVerification({ dispatch: f.dispatch, now: () => 1000 }).activate(wrong, { invite: "b".repeat(64) })).toThrow();
  });
  it.each(["S", "C"] as const)("permits only separately consented %s membership work, then locks for reconciliation", async permission => {
    const input = manifest(); input.permissions = [permission]; input.budgets[permission] = 1;
    input.cases = [{ id: "restore", actor: "A", permission, call: { operation: "teams.setMember", team: "X", member: "B", role: "viewer" }, expected: "success" }];
    const f = fixture(input); f.activate(); f.enroll(); f.dispatch.mockResolvedValue(null);
    expect(await execute(f, "restore", a)).toMatchObject({ stage: "backend_success", reconciliationRequired: true });
    expect(f.dispatch.mock.calls[0][1].accessToken).toBe(a.accessToken);
    expect(f.boundary.status(a).stopped).toBe(true);
  });
  it("withholds incomplete audit windows and unknown invitation metadata", async () => {
    for (const [operation, rows] of [
      ["teams.events", Array.from({ length: 100 }, () => ({ teamId: "teamX", actor: a.subject, kind: "team.created", at: 100 }))],
      ["invitations.list", [{ invitationId: "unknown", role: "viewer", state: "pending", expiresAt: 900_000 }]],
    ] as const) {
      const input = manifest(); input.cases = [{ id: "read", actor: "A", permission: "R", call: { operation, team: "X" }, expected: "success" }];
      const f = fixture(input); f.activate(); f.enroll(); f.dispatch.mockResolvedValue(rows);
      expect(await execute(f, "read", a)).toMatchObject({ stage: "uncertain", reconciliationRequired: true });
    }
  });
});

describe("unmounted authorization HTTP handler, synthetic auth only", () => {
  it.each([
    { ...configuration, enabled: false }, { ...configuration, production: false },
    { ...configuration, singleProcess: false }, { ...configuration, hosted: true },
    { ...configuration, workersDisabled: false }, { ...configuration, origin: "https://remote.example" },
  ])("fails closed before session resolution for unsafe configuration", async config => {
    const f = fixture(); const session = vi.fn().mockResolvedValue(b);
    const response = await handleAuthorizationVerification(request(), f.boundary, session, config);
    expect(response.status).toBe(404); expect(session).not.toHaveBeenCalled(); expect(f.dispatch).not.toHaveBeenCalled();
  });
  it.each([
    { origin: "https://cross.example" }, { host: "remote.example" }, { authorization: "Bearer synthetic" },
    { forwarded: "host=localhost" }, { "x-forwarded-host": "localhost:3000" },
    { "sec-fetch-site": "cross-site" }, { "content-type": "text/plain" },
  ] as Record<string, string>[])("refuses cross-origin, forwarded and bearer requests before authentication", async headers => {
    const f = fixture(); const session = vi.fn().mockResolvedValue(b);
    const response = await handleAuthorizationVerification(request({}, headers), f.boundary, session, configuration);
    expect(response.status).toBe(403); expect(session).not.toHaveBeenCalled();
  });
  it("rejects action injection, extra actor/token/function fields, query strings and oversized bodies", async () => {
    const f = fixture(); f.activate(); f.enroll();
    for (const body of [{ action: "activate" }, { action: "status", actor: "A" }, { action: "prepare", caseId: "foreign-read", reviewed: true, token: "forged" }, { action: "status", padding: "x".repeat(4096) }]) {
      expect((await handleAuthorizationVerification(request(body), f.boundary, async () => b, configuration)).status).toBe(400);
    }
    expect((await handleAuthorizationVerification(request({}, {}, origin + "/unmounted?function=claim"), f.boundary, async () => b, configuration)).status).toBe(400);
    expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("keeps session loss local rather than calling it backend denial", async () => {
    const f = fixture(); f.activate();
    const response = await handleAuthorizationVerification(request(), f.boundary, async () => null, configuration);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ stage: "local_refused", code: "UNAUTHENTICATED" });
    expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("sanitizes authentication errors and returns no cache or CORS credentials", async () => {
    const f = fixture(); f.activate();
    const response = await handleAuthorizationVerification(request(), f.boundary, async () => { throw new Error(a.accessToken); }, configuration);
    expect(await response.text()).not.toContain(a.accessToken);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
  it("has no HTTP activation, resume or credential acceptance and cannot run without configuration", async () => {
    const f = fixture(); const getSession = vi.fn().mockResolvedValue(b);
    expect((await handleAuthorizationVerification(request(), f.boundary, getSession)).status).toBe(404);
    f.activate(); f.enroll();
    for (const action of ["activate", "resumeAfterOperatorReview", "deactivate"]) {
      expect((await handleAuthorizationVerification(request({ action }), f.boundary, getSession, configuration)).status).toBe(400);
    }
    const get = new Request(origin + "/unmounted", { headers: { host: "localhost:3000", origin } });
    expect((await handleAuthorizationVerification(get, f.boundary, getSession, configuration)).status).toBe(400);
    expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("binds manifest activation to the configured origin and clears prepared review on auth loss", async () => {
    const f = fixture(); f.activate(); f.enroll();
    const prepared = f.boundary.prepare(b, "member-read", true);
    await handleAuthorizationVerification(request(), f.boundary, async () => null, configuration);
    await expect(f.boundary.execute(b, "member-read", prepared.nonce)).rejects.toThrow("RECONCILE_REQUIRED");
    const response = await handleAuthorizationVerification(new Request("http://127.0.0.1:3000/unmounted", { method: "POST", headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" }, body: "{}" }), f.boundary, async () => b, { ...configuration, origin: "http://127.0.0.1:3000" });
    expect(response.status).toBe(403); expect(f.dispatch).not.toHaveBeenCalled();
  });
  it("runs the explicit prepare/execute pair, but cannot auto-replay via the HTTP action", async () => {
    const f = fixture(); f.activate(); f.enroll(); f.dispatch.mockRejectedValue(new ConvexError("FORBIDDEN"));
    const preparedResponse = await handleAuthorizationVerification(request({ action: "prepare", caseId: "foreign-read", reviewed: true }), f.boundary, async () => b, configuration);
    const prepared = await preparedResponse.json();
    const body = { action: "execute", caseId: "foreign-read", nonce: prepared.nonce };
    const first = await handleAuthorizationVerification(request(body), f.boundary, async () => b, configuration);
    expect(await first.json()).toMatchObject({ stage: "backend_application_error", code: "FORBIDDEN" });
    expect((await handleAuthorizationVerification(request(body), f.boundary, async () => b, configuration)).status).toBe(409);
    expect(f.dispatch).toHaveBeenCalledTimes(1);
  });
  it("bounds streamed bytes without trusting Content-Length and clears a stalled-body timer", async () => {
    const f = fixture(); f.activate(); f.enroll();
    const encoder = new TextEncoder();
    const oversized = new Request(origin + "/unmounted", { method: "POST", headers: { host: "localhost:3000", origin, "content-type": "application/json", "content-length": "2" }, body: new ReadableStream({ start(controller) { controller.enqueue(encoder.encode("x".repeat(4097))); controller.close(); } }), duplex: "half" } as RequestInit);
    expect((await handleAuthorizationVerification(oversized, f.boundary, async () => b, configuration)).status).toBe(400);
    vi.useFakeTimers();
    try {
      const cancel = vi.fn();
      const stalled = new Request(origin + "/unmounted", { method: "POST", headers: { host: "localhost:3000", origin, "content-type": "application/json" }, body: new ReadableStream({ cancel }), duplex: "half" } as RequestInit);
      const pending = handleAuthorizationVerification(stalled, f.boundary, async () => b, configuration);
      await vi.advanceTimersByTimeAsync(5001);
      expect((await pending).status).toBe(400);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(f.dispatch).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
