import { afterEach, describe, expect, it, vi } from "vitest";
import { handleObservationRequest } from "../../src/lib/factory/observation-request";
import { observationFixture, observationReply } from "../fixtures/observation";
import { summarizeRecordedRun } from "../../src/lib/domain/workflow-contracts";

const scope = "teamId=syntheticteam&runId=syntheticrun";
const request = () => new Request(`https://app.reprorelay.dev/api/workspace/observation?${scope}`);
const session = { subject: "synthetic_viewer", sessionId: "synthetic_session", accessToken: "synthetic_token", expiresAt: Date.now() + 60_000 };
afterEach(() => vi.useRealTimers());

describe("recorded observation request authorization, tests first", () => {
  it("denies anonymous access before reading records or invoking a workflow", async () => {
    const read = vi.fn(); const summarize = vi.fn();
    const response = await handleObservationRequest(request(), { session: async () => null, read, summarize });
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('{"state":"unavailable"}');
    expect(read).not.toHaveBeenCalled(); expect(summarize).not.toHaveBeenCalled();
  });

  it.each(["FORBIDDEN", "NOT_FOUND", "UNAUTHENTICATED"])("withholds foreign or removed-member reads (%s)", async code => {
    const read = vi.fn(async () => { throw new Error(`${code}: synthetic private provider payload`); });
    const summarize = vi.fn();
    const response = await handleObservationRequest(request(), { session: async () => session, read, summarize });
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"state":"unavailable"}');
    expect(summarize).not.toHaveBeenCalled(); expect(read).toHaveBeenCalledTimes(1);
  });

  it.each(["&role=owner", "&approved=true", "&result=passed", "&runId=otherrun"])("rejects client authority or ambiguous scope %s", async extra => {
    const read = vi.fn(); const summarize = vi.fn(); const authenticate = vi.fn(async () => session);
    const response = await handleObservationRequest(new Request(`${request().url}${extra}`), { session: authenticate, read, summarize });
    expect(response.status).toBe(400);
    expect(authenticate).not.toHaveBeenCalled(); expect(read).not.toHaveBeenCalled(); expect(summarize).not.toHaveBeenCalled();
  });
});

describe("bounded observation processing", () => {
  function dependencies(source = observationFixture()) {
    return { session: vi.fn(async () => session), read: vi.fn(async () => structuredClone(source)), summarize: vi.fn(async (input: unknown) => summarizeRecordedRun(input)) };
  }

  it.each([true, false])("binds completed assertions and counts exactly (passing %s)", async passed => {
    const source = observationFixture("completed", "execution_failed", passed); const deps = dependencies(source);
    const response = await handleObservationRequest(request(), deps);
    expect(response.status).toBe(200); expect(await response.json()).toEqual(observationReply(source));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(deps.read).toHaveBeenCalledTimes(2); expect(deps.summarize).toHaveBeenCalledTimes(1);
    expect(Object.keys(deps.summarize.mock.calls[0][0] as object).sort()).toEqual(["plan", "result", "status", "version"]);
  });

  it.each(["execution_failed", "cleanup_failed", "lease_expired"])("preserves recorded %s with no assertion claims", async code => {
    const source = observationFixture("failed", code); const deps = dependencies(source);
    const response = await handleObservationRequest(request(), deps);
    expect(response.status).toBe(200); expect(await response.json()).toEqual(observationReply(source));
    expect(Object.keys(deps.summarize.mock.calls[0][0] as object).sort()).toEqual(["failureCode", "plan", "status", "version"]);
  });

  it.each(["awaiting_approval", "queued", "running", "cancelled", "verified"])("rejects unsupported lifecycle %s without starting Mastra", async status => {
    const source = observationFixture(); Object.assign(source.record, { status }); Object.assign(source.view, { status });
    const deps = dependencies(source); expect((await handleObservationRequest(request(), deps)).status).toBe(503);
    expect(deps.summarize).not.toHaveBeenCalled();
  });

  it.each(["foreign_run", "foreign_team", "member_subject", "missing_join", "origin", "plan", "result_alignment", "contradictory"])("withholds invalid source %s", async change => {
    const source = observationFixture();
    if (change === "foreign_run") source.record._id = "otherrun";
    if (change === "foreign_team") source.record.teamId = "otherteam";
    if (change === "member_subject") source.member.subject = "other_subject";
    if (change === "missing_join") Object.assign(source.view, { report: null });
    if (change === "origin") source.view.target.origin = "https://other.reprorelay.dev";
    if (change === "plan") source.view.plan = { ...source.view.plan, path: "/changed" };
    if (change === "result_alignment") source.record.result!.assertions[0].step = 0;
    if (change === "contradictory") Object.assign(source.record, { failureCode: "cleanup_failed" });
    const deps = dependencies(source); expect((await handleObservationRequest(request(), deps)).status).toBe(503);
    expect(deps.summarize).not.toHaveBeenCalled();
  });

  it.each(["record", "report", "target", "membership", "role", "membership_replaced"])("discards a stale %s source after processing", async change => {
    const source = observationFixture(); const changed = structuredClone(source);
    if (change === "record") { changed.record.reportId = "changedreport"; }
    if (change === "report") changed.view.report.description = "Changed";
    if (change === "target") changed.view.target.enabled = false;
    if (change === "membership") changed.member.subject = "removed";
    if (change === "role") Object.assign(changed.member, { role: "owner" });
    if (change === "membership_replaced") changed.member._id = "newmembership";
    const deps = dependencies(source); deps.read.mockResolvedValueOnce(source).mockResolvedValueOnce(changed);
    const response = await handleObservationRequest(request(), deps);
    expect(response.status).toBe(503); expect(await response.text()).toBe('{"state":"unavailable"}');
    expect(deps.summarize).toHaveBeenCalledTimes(1);
  });

  it.each(["subject", "sessionId", "expiry", "sign_out"])("discards a changed session (%s)", async change => {
    const deps = dependencies(); const next = { ...session };
    if (change === "subject") next.subject = "other_subject";
    if (change === "sessionId") next.sessionId = "new_session";
    if (change === "expiry") next.expiresAt = 1;
    deps.session.mockResolvedValueOnce(session).mockResolvedValueOnce(change === "sign_out" ? null! : next);
    expect((await handleObservationRequest(request(), deps)).status).toBe(503); expect(deps.read).toHaveBeenCalledTimes(1);
  });

  it.each(["count", "step", "boolean", "status", "unknown", "failure_category"])("rejects malformed or misbound output %s", async change => {
    const source = observationFixture(); const output: Record<string, unknown> = { ...observationReply(source).summary };
    if (change === "count") output.passedCount = 99;
    if (change === "step") output.assertions = [{ step: 0, passed: false }, { step: 3, passed: true }];
    if (change === "boolean") output.assertions = [{ step: 1, passed: true }, { step: 3, passed: false }];
    if (change === "status") output.status = "failed";
    if (change === "unknown") output.verified = true;
    if (change === "failure_category") Object.assign(output, { status: "failed", observation: "cleanup_failed", assertions: null });
    const deps = { ...dependencies(source), summarize: vi.fn(async () => output) };
    const response = await handleObservationRequest(request(), deps); expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"state":"unavailable"}'); expect(deps.summarize).toHaveBeenCalledTimes(1);
  });

  it("keeps an independent input baseline if a workflow mutates its argument", async () => {
    const source = observationFixture(); const deps = { ...dependencies(source), summarize: vi.fn(async (input: unknown) => {
      const record = input as { result: { assertions: { passed: boolean }[] } }; record.result.assertions[0].passed = true;
      return summarizeRecordedRun(input);
    }) };
    expect((await handleObservationRequest(request(), deps)).status).toBe(503);
    expect(source.record.result!.assertions[0].passed).toBe(false);
  });

  it("rejects a well-formed summary for a different recorded failure category", async () => {
    const source = observationFixture("failed", "cleanup_failed");
    const deps = { ...dependencies(source), summarize: vi.fn(async () => summarizeRecordedRun({ version: 1, status: "failed", plan: source.record.plan, failureCode: "execution_failed" })) };
    expect((await handleObservationRequest(request(), deps)).status).toBe(503);
  });

  it("sanitizes workflow rejection without rereading, retrying or replacing the outcome", async () => {
    const source = observationFixture(); const before = structuredClone(source);
    const deps = dependencies(source); deps.summarize.mockRejectedValue(new Error("Synthetic private error"));
    const response = await handleObservationRequest(request(), deps);
    expect(await response.text()).toBe('{"state":"unavailable"}'); expect(deps.summarize).toHaveBeenCalledTimes(1);
    expect(deps.read).toHaveBeenCalledTimes(1); expect(source).toEqual(before);
  });

  it.each(["session", "read", "summarize"] as const)("bounds a stalled %s and discards its late response", async stage => {
    vi.useFakeTimers();
    const deps = dependencies(); let finish!: (value: never) => void;
    deps[stage].mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }) as never);
    const response = handleObservationRequest(request(), deps, 50);
    await vi.advanceTimersByTimeAsync(51);
    expect((await response).status).toBe(503);
    const calls = deps.read.mock.calls.length;
    finish((stage === "session" ? session : stage === "read" ? observationFixture() : observationReply().summary) as never);
    await vi.advanceTimersByTimeAsync(1);
    expect(deps.read).toHaveBeenCalledTimes(calls);
    expect(deps.summarize.mock.calls.length).toBe(stage === "summarize" ? 1 : 0);
  });

  it("cancels disconnected requests before any source read", async () => {
    const controller = new AbortController(); controller.abort(); const deps = dependencies();
    expect((await handleObservationRequest(new Request(request(), { signal: controller.signal }), deps)).status).toBe(503);
    expect(deps.session).not.toHaveBeenCalled(); expect(deps.read).not.toHaveBeenCalled();
  });
});
