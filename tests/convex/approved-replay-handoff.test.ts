// @vitest-environment node
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import { WorkerBroker, type WorkerBackend, type WorkerSession } from "../../src/lib/factory/worker-broker";
import { executeWorkerOnce, type WorkerOperations } from "../../src/lib/factory/worker-once";
import { WorkerError } from "../../src/lib/domain/worker";
import { AnchorError } from "../../src/lib/integrations/anchor";
import type { ReproductionPlan, RunResult } from "../../src/lib/domain/plan";

const modules = import.meta.glob("../../convex/**/*.ts");
const actions = [{ kind: "click" as const, selector: '[data-testid="navigation-toggle"]' }, { kind: "assert_text" as const, selector: '[data-testid="navigation-state"]', expected: "Open" }];
const mismatch: RunResult = { assertions: [{ step: 1, passed: false }] };

// The production broker runs in Node; all generated Convex functions run in convex-test.
// Sessions and browser callbacks below are synthetic and make no network or browser calls.
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_handoffOwner", issuer: "https://api.workos.com/" });
  const developer = t.withIdentity({ subject: "user_handoffDeveloper", issuer: "https://api.workos.com/" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic approved replay handoff" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_handoffDeveloper", role: "developer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Owned synthetic navigation fixture", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic navigation panel mismatch", description: "In-memory handoff evidence using a synthetic executor, not a real browser observation." });
  const session: WorkerSession = { subject: "user_handoffDeveloper", sessionId: "syntheticHandoffSession", accessToken: "synthetic-handoff-server-credential", expiresAt: Date.now() + 600_000 };
  function account(token: string) {
    if (token !== session.accessToken) throw new WorkerError("INVALID_CREDENTIAL");
    return developer;
  }
  const backend: WorkerBackend = {
    teams: vi.fn(async token => (await account(token).query(api.teams.mine, {})).flatMap(({ team, role }) => team ? [{ id: team._id, name: team.name, role }] : [])),
    claim: vi.fn(async (token, requestedTeamId, runId) => {
      const run = await account(token).mutation(api.runs.claimNext, { teamId: requestedTeamId as Id<"teams">, ...(runId === undefined ? {} : { runId: runId as Id<"runs"> }) });
      return run ? { id: run._id, plan: run.plan, leaseUntil: run.leaseUntil } : null;
    }),
    complete: vi.fn(async (token, runId, result) => { await account(token).mutation(api.runs.complete, { runId: runId as Id<"runs">, result }); }),
    fail: vi.fn(async (token, runId, failureCode) => { await account(token).mutation(api.runs.fail, { runId: runId as Id<"runs">, failureCode }); }),
  };
  const broker = new WorkerBroker(backend);
  const request = () => developer.mutation(api.runs.request, { reportId, path: "/navigation", actions });
  const approve = (runId: Id<"runs">) => owner.mutation(api.runs.approve, { runId });
  const inspect = (runId: Id<"runs">) => developer.query(api.runs.inspect, { teamId, runId });
  async function pair(runId: Id<"runs">): Promise<WorkerOperations> {
    const proof = "s".repeat(43);
    const pairing = broker.create(proof, runId);
    expect(await broker.context(pairing.requestId, session)).toMatchObject({ runId, state: "pending", teamId: null });
    await broker.approve(pairing.requestId, pairing.comparison, teamId, session);
    const grant = broker.redeem(pairing.requestId, proof);
    if (grant.status !== "approved") throw new Error("Synthetic handoff did not approve");
    expect(grant).toMatchObject({ runId, teamId });
    expect((await inspect(runId)).run.status).toMatch(/^(awaiting_approval|queued)$/);
    return { claim: () => broker.claim(grant.capability), complete: result => broker.complete(grant.capability, result), fail: code => broker.fail(grant.capability, code) };
  }
  return { t, owner, developer, teamId, targetId, reportId, session, backend, broker, request, approve, inspect, pair };
}

describe("approved exact replay handoff through production broker and local Convex functions", () => {
  it("does not claim an unapproved exact request or fall back to an older eligible run", async () => {
    const { backend, request, approve, inspect, pair } = await setup();
    const older = await request();
    await approve(older);
    const selected = await request();
    const client = await pair(selected);
    const validate = vi.fn(async (plan: ReproductionPlan) => plan);
    const syntheticBrowser = vi.fn(async () => mismatch);
    expect(await executeWorkerOnce(client, validate, syntheticBrowser)).toBe("empty");
    expect(validate).not.toHaveBeenCalled();
    expect(syntheticBrowser).not.toHaveBeenCalled();
    expect(backend.claim).toHaveBeenCalledTimes(1);
    expect(backend.complete).not.toHaveBeenCalled();
    expect(backend.fail).not.toHaveBeenCalled();
    expect((await inspect(selected)).run.status).toBe("awaiting_approval");
    expect((await inspect(older)).run.status).toBe("queued");
    await expect(client.claim()).rejects.toThrow("INVALID_CREDENTIAL");
  });

  it("hands off the exact independently approved immutable plan and records a synthetic mismatch", async () => {
    const { backend, request, approve, inspect, pair, session, teamId } = await setup();
    const syntheticBrowser = vi.fn(async (plan: ReproductionPlan) => {
      expect((await inspect(selected)).run.status).toBe("running");
      expect(plan).toEqual(approvedPlan);
      return mismatch;
    });
    const older = await request();
    await approve(older);
    const selected = await request();
    expect((await inspect(selected)).run).toMatchObject({ status: "awaiting_approval", observation: { kind: "not_recorded" } });
    expect(syntheticBrowser).not.toHaveBeenCalled();
    await approve(selected);
    const approved = await inspect(selected);
    const approvedPlan = approved.run.plan;
    expect(approved.run).toMatchObject({ status: "queued", approvedBy: "user_handoffOwner", requestedBy: "user_handoffDeveloper" });
    expect(syntheticBrowser).not.toHaveBeenCalled();
    const client = await pair(selected);
    expect(backend.claim).not.toHaveBeenCalled();
    expect(syntheticBrowser).not.toHaveBeenCalled();
    const validate = vi.fn(async (plan: ReproductionPlan) => plan);
    expect(await executeWorkerOnce(client, validate, syntheticBrowser)).toBe("completed");
    expect(backend.claim).toHaveBeenCalledExactlyOnceWith(session.accessToken, teamId, selected);
    expect(validate).toHaveBeenCalledExactlyOnceWith(approvedPlan);
    expect(syntheticBrowser).toHaveBeenCalledTimes(1);
    expect(backend.complete).toHaveBeenCalledExactlyOnceWith(session.accessToken, selected, mismatch);
    expect(backend.fail).not.toHaveBeenCalled();
    const finished = await inspect(selected);
    expect(finished.run).toMatchObject({ status: "completed", plan: approvedPlan, claimedBy: "user_handoffDeveloper", observation: { kind: "assertion_mismatch", assertions: mismatch.assertions } });
    expect(finished.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed", "run.completed"]);
    expect((await inspect(older)).run.status).toBe("queued");
    await expect(client.claim()).rejects.toThrow("INVALID_CREDENTIAL");
  });

  it("records a synthetic executor failure once without replaying the browser or selecting another run", async () => {
    const { backend, request, approve, inspect, pair, session } = await setup();
    const selected = await request();
    await approve(selected);
    const client = await pair(selected);
    const syntheticBrowser = vi.fn(async () => { throw new AnchorError("execution_failed"); });
    await expect(executeWorkerOnce(client, async plan => plan, syntheticBrowser)).rejects.toThrow("INVALID_STATE");
    expect(syntheticBrowser).toHaveBeenCalledTimes(1);
    expect(backend.claim).toHaveBeenCalledTimes(1);
    expect(backend.fail).toHaveBeenCalledExactlyOnceWith(session.accessToken, selected, "execution_failed");
    expect(backend.complete).not.toHaveBeenCalled();
    const failed = await inspect(selected);
    expect(failed.run).toMatchObject({ status: "failed", observation: { kind: "execution_failed", assertions: null } });
    expect(failed.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed", "run.failed"]);
    await expect(client.claim()).rejects.toThrow("INVALID_CREDENTIAL");
  });

  it("preserves a committed result after an uncertain completion response without failure or retry", async () => {
    const { backend, request, approve, inspect, pair } = await setup();
    const selected = await request();
    await approve(selected);
    const complete = backend.complete;
    backend.complete = vi.fn(async (...args: Parameters<WorkerBackend["complete"]>) => { await complete(...args); throw new Error("Synthetic response loss after local commit"); });
    const client = await pair(selected);
    const syntheticBrowser = vi.fn(async () => mismatch);
    await expect(executeWorkerOnce(client, async plan => plan, syntheticBrowser)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(syntheticBrowser).toHaveBeenCalledTimes(1);
    expect(backend.claim).toHaveBeenCalledTimes(1);
    expect(backend.complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(backend.fail).not.toHaveBeenCalled();
    const finished = await inspect(selected);
    expect(finished.run).toMatchObject({ status: "completed", observation: { kind: "assertion_mismatch", assertions: mismatch.assertions } });
    expect(finished.events.filter(event => event.kind === "run.completed")).toHaveLength(1);
    expect(finished.events.some(event => event.kind === "run.failed")).toBe(false);
    await expect(client.complete(mismatch)).rejects.toThrow("INVALID_CREDENTIAL");
    await expect(client.fail("execution_failed")).rejects.toThrow("INVALID_CREDENTIAL");
    await expect(client.claim()).rejects.toThrow("INVALID_CREDENTIAL");
    expect(backend.fail).not.toHaveBeenCalled();
    expect(backend.complete).toHaveBeenCalledTimes(1);
  });
});
