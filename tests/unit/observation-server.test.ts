/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { GET } from "../../src/app/api/workspace/observation/route";
import { mastra } from "../../src/mastra";

const transport = vi.hoisted(() => ({ query: vi.fn(), auth: vi.fn(), clients: vi.fn(), authenticate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@workos-inc/authkit-nextjs", () => ({ withAuth: transport.auth }));
vi.mock("../../src/lib/integrations/worker-session", () => ({ verifyWorkerSession: transport.authenticate }));
vi.mock("convex/browser", () => ({ ConvexHttpClient: class {
  constructor(url: string, options: unknown) { transport.clients(url, options); }
  query = transport.query;
} }));

const modules = import.meta.glob("../../convex/**/*.ts");
const network = vi.fn(() => Promise.reject(new Error("OBSERVATION_NETWORK_FORBIDDEN")));
const session = { subject: "user_summaryViewer", sessionId: "synthetic_session", accessToken: "synthetic_user_jwt", expiresAt: Date.now() + 600_000 };

beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("fetch", network);
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://synthetic.convex.cloud");
  transport.authenticate.mockResolvedValue(session);
});
afterEach(() => { expect(network).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_summaryOwner" });
  const viewer = t.withIdentity({ subject: session.subject, role: "owner" });
  const outsider = t.withIdentity({ subject: "user_summaryOutsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic summary team" });
  await owner.mutation(api.teams.setMember, { teamId, subject: session.subject, role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await owner.mutation(api.reports.create, { teamId, targetId, title: "Synthetic summary report", description: "Inert report, no live data" });
  const runId = await owner.mutation(api.runs.request, { reportId, path: "/navigation", actions: [
    { kind: "click", selector: '[data-testid="open"]' }, { kind: "assert_text", selector: '[data-testid="panel"]', expected: "Open" },
    { kind: "assert_text", selector: '[data-testid="status"]', expected: "Ready" },
  ] });
  const request = () => new Request(`https://app.reprorelay.dev/api/workspace/observation?${new URLSearchParams({ teamId, runId })}`);
  transport.query.mockImplementation((query, args) => viewer.query(query, args));
  const frozen = () => t.run(async ctx => ({ runs: await ctx.db.query("runs").collect(), events: await ctx.db.query("events").collect(), notifications: await ctx.db.query("notifications").collect() }));
  const complete = async (passed = false) => t.run(ctx => ctx.db.patch("runs", runId, { status: "completed", result: { assertions: [{ step: 1, passed }, { step: 2, passed: true }] }, completedAt: Date.now() }));
  return { t, owner, viewer, outsider, teamId, targetId, reportId, runId, request, frozen, complete };
}

describe("actual application route to registered Mastra workflow with synthetic Convex records", () => {
  it.each([true, false])("executes both registered steps for completed observations (passing %s) using user-scoped reads only", async passed => {
    const h = await setup(); await h.complete(passed); const before = await h.frozen();
    const response = await GET(h.request()); expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.summary).toMatchObject({ status: "completed", observation: passed ? "assertions_passed" : "assertion_mismatch", assertionCount: 2, passedCount: passed ? 2 : 1, failedCount: passed ? 0 : 1, assertions: [{ step: 1, passed }, { step: 2, passed: true }] });
    expect(result).toMatchObject({ teamId: h.teamId, runId: h.runId });
    expect(transport.query.mock.calls.map(([query]) => getFunctionName(query))).toEqual(["runs:inspect", "runs:get", "teams:members", "runs:inspect", "runs:get", "teams:members"]);
    for (const [, options] of transport.clients.mock.calls) expect(options).toMatchObject({ auth: session.accessToken, logger: false });
    expect(await h.frozen()).toEqual(before);
    // Reopening a request computes again without a shared tenant cache, terminal writes or notifications.
    expect((await GET(h.request())).status).toBe(200); expect(await h.frozen()).toEqual(before);
  });

  it.each(["execution_failed", "cleanup_failed", "lease_expired"] as const)("preserves terminal %s through the application adapter", async failureCode => {
    const h = await setup();
    await h.t.run(ctx => ctx.db.patch("runs", h.runId, { status: "failed", failureCode, completedAt: Date.now() }));
    const before = await h.frozen(); const response = await GET(h.request());
    expect(response.status).toBe(200); expect((await response.json()).summary).toEqual({ version: 1, source: "recorded_observations", status: "failed", observation: failureCode, assertions: null });
    expect(await h.frozen()).toEqual(before);
  });

  it("denies anonymous requests without querying Convex", async () => {
    const h = await setup(); transport.authenticate.mockResolvedValue(null);
    expect((await GET(h.request())).status).toBe(401); expect(transport.query).not.toHaveBeenCalled();
  });

  it.each(["foreign_member", "foreign_run", "removed_member", "anonymous_backend"])("retains real Convex authorization denial for %s", async denial => {
    const h = await setup(); await h.complete();
    let request = h.request();
    if (denial === "foreign_member") transport.query.mockImplementation((query, args) => h.outsider.query(query, args));
    if (denial === "foreign_run") {
      const other = await h.outsider.mutation(api.teams.create, { name: "Other synthetic team" });
      transport.query.mockImplementation((query, args) => h.outsider.query(query, args));
      transport.authenticate.mockResolvedValue({ ...session, subject: "user_summaryOutsider" });
      request = new Request(`https://app.reprorelay.dev/api/workspace/observation?teamId=${other}&runId=${h.runId}`);
    }
    if (denial === "removed_member") await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: session.subject });
    if (denial === "anonymous_backend") transport.query.mockImplementation((query, args) => h.t.query(query, args));
    const before = await h.frozen(); const response = await GET(request);
    expect(response.status).toBe(503); expect(await response.text()).toBe('{"state":"unavailable"}');
    expect(await h.frozen()).toEqual(before);
  });

  it.each(["report", "target", "origin", "assertions", "nonterminal"])("rejects invalid atomic joined context or recorded data (%s)", async change => {
    const h = await setup(); await h.complete();
    const other = await h.outsider.mutation(api.teams.create, { name: "Foreign context" });
    const targetId = await h.outsider.mutation(api.targets.register, { teamId: other, name: "Foreign target", origin: "https://other.reprorelay.dev", authorizedToTest: true });
    const reportId = await h.outsider.mutation(api.reports.create, { teamId: other, targetId, title: "Private report", description: "Must be withheld" });
    await h.t.run(async ctx => {
      if (change === "report") await ctx.db.patch("runs", h.runId, { reportId });
      if (change === "target") await ctx.db.patch("runs", h.runId, { targetId });
      if (change === "origin") await ctx.db.patch("targets", h.targetId, { origin: "https://changed.reprorelay.dev" });
      if (change === "assertions") await ctx.db.patch("runs", h.runId, { result: { assertions: [{ step: 0, passed: true }] } });
      if (change === "nonterminal") await ctx.db.patch("runs", h.runId, { status: "running" });
    });
    const before = await h.frozen(); const response = await GET(h.request());
    expect(response.status).toBe(503); expect(await response.text()).toBe('{"state":"unavailable"}'); expect(await h.frozen()).toEqual(before);
  });

  it("rejects actual membership removal between the source read and publication", async () => {
    const h = await setup(); await h.complete(); const query = transport.query.getMockImplementation()!;
    let reads = 0;
    transport.query.mockImplementation(async (fn, args) => {
      if (++reads === 4) await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: session.subject });
      return query(fn, args);
    });
    const response = await GET(h.request()); expect(response.status).toBe(503); expect(await response.text()).toBe('{"state":"unavailable"}');
    expect((await h.owner.query(api.runs.get, { runId: h.runId })).status).toBe("completed");
  });

  it.each(["workflow_failure", "misbound_output"])("keeps all runs, audits and notifications inert after %s in the actual application path", async failure => {
    const h = await setup(); await h.complete(); const before = await h.frozen();
    const start = vi.fn(async () => failure === "workflow_failure" ? { status: "failed", error: "Synthetic private diagnostic" } : { status: "success", result: { version: 1, source: "recorded_observations", status: "completed", observation: "assertions_passed", assertions: [{ step: 1, passed: true }, { step: 2, passed: true }], assertionCount: 2, passedCount: 2, failedCount: 0 } });
    vi.spyOn(mastra.getWorkflow("recordedObservationWorkflow"), "createRun").mockResolvedValue({ start, cancel: vi.fn(async () => {}) } as never);
    const response = await GET(h.request());
    expect(response.status).toBe(503); expect(await response.text()).toBe('{"state":"unavailable"}');
    expect(await h.frozen()).toEqual(before); expect(start).toHaveBeenCalledTimes(1);
    expect(transport.query.mock.calls.map(([query]) => getFunctionName(query))).toEqual(["runs:inspect", "runs:get", "teams:members"]);
  });
});
