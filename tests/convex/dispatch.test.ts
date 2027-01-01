/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();

const modules = import.meta.glob("../../convex/**/*.ts");
// References let the authorization contracts run against absent endpoints first.
const register = makeFunctionReference<"mutation">("dispatch:register");
const heartbeat = makeFunctionReference<"mutation">("dispatch:heartbeat");
const stop = makeFunctionReference<"mutation">("dispatch:stop");
const overview = makeFunctionReference<"query">("dispatch:overview");
const progress = makeFunctionReference<"mutation">("dispatch:progress");
const actions = [{ kind: "assert_text" as const, selector: '[data-testid="panel"]', expected: "Open" }];
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

async function setup() {
  vi.stubEnv("REPRORELAY_EXECUTION_PRICE", JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: 1, expiresAt: Date.now() + 600_000 }));
  const t = convexTest(schema, modules);
  const actor = (subject: string) => t.withIdentity({ subject: `user_${subject}`, issuer: "https://api.workos.com/" });
  const owner = actor("owner"), dev = actor("dev"), viewer = actor("viewer"), outsider = actor("outsider");
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic dispatch team" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_dev", role: "developer" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_viewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Owned fixture", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await dev.mutation(api.reports.create, { teamId, targetId, title: "Panel remains closed", description: "Open the panel." });
  const request = () => dev.mutation(api.runs.request, { reportId, path: "/", actions });
  const expiresAt = Date.now() + 500_000;
  const enroll = () => dev.mutation(register, { teamId, maxRuns: 2, expiresAt });
  return { t, owner, dev, viewer, outsider, teamId, targetId, request, enroll, expiresAt };
}

describe("authorized automatic dispatch (synthetic Convex)", () => {
  it("blocks unaffordable dispatch without occupying the worker or consuming a claim", async () => {
    const h = await setup(); const runId = await h.request();
    await h.owner.mutation(api.runs.approve, { runId });
    const workerId = await h.enroll();
    vi.stubEnv("REPRORELAY_EXECUTION_PRICE", JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: 5_000_001, expiresAt: Date.now() + 600_000 }));
    expect(await h.dev.mutation(api.runs.claimNext, { teamId: h.teamId, workerId })).toBeNull();
    expect(await h.t.run(ctx => ctx.db.get("workers", workerId))).toMatchObject({ state: "waiting", claims: 0 });
    expect((await h.owner.query(api.runs.spending, { teamId: h.teamId })).reservedMicros).toBe(0);
    vi.stubEnv("REPRORELAY_EXECUTION_PRICE", JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: 1, expiresAt: Date.now() + 600_000 }));
    expect((await h.dev.mutation(api.runs.claimNext, { teamId: h.teamId, workerId }))?._id).toBe(runId);
    expect((await h.owner.query(api.runs.spending, { teamId: h.teamId })).reservedMicros).toBe(1);
  });
  it("denies anonymous, viewers and outsiders registration and scopes reads", async () => {
    const { t, dev, viewer, outsider, teamId, expiresAt } = await setup();
    const args = { teamId, expiresAt, maxRuns: 2 };
    await expect(t.mutation(register, args)).rejects.toThrow("UNAUTHENTICATED");
    await expect(viewer.mutation(register, args)).rejects.toThrow("FORBIDDEN");
    await expect(outsider.mutation(register, args)).rejects.toThrow("FORBIDDEN");
    await expect(outsider.query(overview, { teamId })).rejects.toThrow("FORBIDDEN");
    expect((await dev.query(overview, { teamId })).workers).toEqual([]);
  });
  it("rejects unbounded budgets and deadlines", async () => {
    const { dev, teamId, expiresAt } = await setup();
    for (const maxRuns of [0, 6, 1.5]) await expect(dev.mutation(register, { teamId, expiresAt, maxRuns })).rejects.toThrow("INVALID_REQUEST");
    for (const deadline of [Date.now() - 1, Date.now() + 700_000]) await expect(dev.mutation(register, { teamId, maxRuns: 1, expiresAt: deadline })).rejects.toThrow("INVALID_REQUEST");
  });
  it("waits for independent approval and binds claims to an executor budget", async () => {
    const { dev, owner, teamId, request, enroll } = await setup();
    const workerId = await enroll();
    const runId = await request();
    expect(await dev.mutation(api.runs.claimNext, { teamId, workerId })).toBeNull();
    await owner.mutation(api.runs.approve, { runId });
    const run = await dev.mutation(api.runs.claimNext, { teamId, workerId });
    expect(run).toMatchObject({ _id: runId, workerId, progress: { stage: "claimed" } });
    expect(await dev.mutation(api.runs.claimNext, { teamId, workerId })).toBeNull();
    const state = await dev.query(overview, { teamId });
    expect(state.workers[0]).toMatchObject({ workerId, claims: 1, maxRuns: 2, state: "busy", activeRunId: runId });
  });
  it("rejects forged executor, subject, team and missing worker bindings", async () => {
    const { dev, owner, teamId, request, enroll } = await setup();
    const workerId = await enroll(), runId = await request();
    await expect(owner.mutation(heartbeat, { workerId })).rejects.toThrow("FORBIDDEN");
    await expect(owner.mutation(api.runs.claimNext, { teamId, workerId })).rejects.toThrow("FORBIDDEN");
    const otherTeamId = await dev.mutation(api.teams.create, { name: "Other" });
    await expect(dev.mutation(api.runs.claimNext, { teamId: otherTeamId, workerId })).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.runs.approve, { runId });
    await dev.mutation(api.runs.claimNext, { teamId, workerId });
    await expect(dev.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: true }] } })).rejects.toThrow("INVALID_LEASE");
  });
  it("records ordered execution stages and terminal outcomes atomically", async () => {
    const { dev, owner, teamId, request, enroll } = await setup();
    const workerId = await enroll(), runId = await request();
    await owner.mutation(api.runs.approve, { runId });
    await dev.mutation(api.runs.claimNext, { teamId, workerId });
    await expect(dev.mutation(progress, { workerId, runId, stage: "cleanup" })).rejects.toThrow("INVALID_STATE");
    for (const stage of ["validating", "executing", "cleanup", "recording"]) await dev.mutation(progress, { workerId, runId, stage });
    await expect(dev.mutation(progress, { workerId, runId, stage: "executing" })).rejects.toThrow("INVALID_STATE");
    await dev.mutation(api.runs.complete, { runId, workerId, result: { assertions: [{ step: 0, passed: false }] } });
    expect((await dev.query(api.runs.get, { runId })).status).toBe("completed");
    expect((await dev.query(overview, { teamId })).workers[0]).toMatchObject({ state: "waiting", activeRunId: null, claims: 1 });
  });
  it("reserves budget on claim, never refunds failures, and stops at the cap", async () => {
    const { dev, owner, teamId, request, expiresAt } = await setup();
    const workerId = await dev.mutation(register, { teamId, expiresAt, maxRuns: 1 });
    const runId = await request();
    await owner.mutation(api.runs.approve, { runId });
    await dev.mutation(api.runs.claimNext, { teamId, workerId });
    await dev.mutation(api.runs.fail, { runId, workerId, failureCode: "execution_failed" });
    await expect(dev.mutation(api.runs.claimNext, { teamId, workerId })).rejects.toThrow("WORKER_UNAVAILABLE");
    expect((await dev.query(overview, { teamId })).workers[0]).toMatchObject({ state: "stopped", claims: 1 });
  });
  it("fails closed on membership removal, replacement and target revocation", async () => {
    const { dev, owner, teamId, targetId, request, enroll } = await setup();
    const workerId = await enroll(), runId = await request();
    await owner.mutation(api.runs.approve, { runId });
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    expect(await dev.mutation(api.runs.claimNext, { teamId, workerId })).toBeNull();
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_dev" });
    await expect(dev.mutation(heartbeat, { workerId })).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_dev", role: "developer" });
    await expect(dev.mutation(heartbeat, { workerId })).rejects.toThrow("FORBIDDEN");
  });
  it("treats stale heartbeats as unavailable without releasing a run or replaying it", async () => {
    const { dev, owner, teamId, request, enroll } = await setup();
    const workerId = await enroll(), runId = await request();
    await owner.mutation(api.runs.approve, { runId });
    await dev.mutation(api.runs.claimNext, { teamId, workerId });
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 46_000);
    await expect(dev.mutation(api.runs.claimNext, { teamId, workerId })).rejects.toThrow("WORKER_UNAVAILABLE");
    expect((await dev.query(api.runs.get, { runId })).status).toBe("running");
    expect((await dev.query(overview, { teamId })).workers[0].activeRunId).toBe(runId);
  });
  it("stops explicitly without releasing active work and preserves durable history", async () => {
    const { dev, owner, teamId, request, enroll } = await setup();
    const workerId = await enroll(), runId = await request();
    await owner.mutation(api.runs.approve, { runId });
    await dev.mutation(api.runs.claimNext, { teamId, workerId });
    await dev.mutation(stop, { workerId });
    await expect(dev.mutation(heartbeat, { workerId })).rejects.toThrow("WORKER_UNAVAILABLE");
    expect((await dev.query(api.runs.get, { runId })).status).toBe("running");
    expect((await dev.query(overview, { teamId })).workers[0]).toMatchObject({ state: "stopped", activeRunId: runId });
  });
  it("rolls back executor allowance and the run when the claim audit fails", async () => {
    const { t, dev, owner, teamId, request, enroll } = await setup();
    const workerId = await enroll(), runId = await request();
    await owner.mutation(api.runs.approve, { runId });
    vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(dev.mutation(api.runs.claimNext, { teamId, workerId })).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    expect(await t.run(ctx => ctx.db.get("runs", runId))).toMatchObject({ status: "queued" });
    expect((await dev.query(overview, { teamId })).workers[0]).toMatchObject({ state: "waiting", claims: 0, activeRunId: null });
  });
  it("admits one competing executor and consumes only that allowance", async () => {
    const { dev, owner, teamId, request, enroll } = await setup();
    const first = await enroll(), second = await enroll();
    for (let index = 0; index < 2; index++) await owner.mutation(api.runs.approve, { runId: await request() });
    const claimed = await Promise.all([dev.mutation(api.runs.claimNext, { teamId, workerId: first }), dev.mutation(api.runs.claimNext, { teamId, workerId: second })]);
    expect(claimed.filter(Boolean)).toHaveLength(1);
    expect((await dev.query(overview, { teamId })).workers.reduce((total: number, worker: { claims: number }) => total + worker.claims, 0)).toBe(1);
  });
  it("rejects expired registrations and does not renew their deadlines", async () => {
    const { dev, teamId, expiresAt, enroll } = await setup();
    const workerId = await enroll();
    await dev.mutation(heartbeat, { workerId });
    expect((await dev.query(overview, { teamId })).workers[0].expiresAt).toBe(expiresAt);
    vi.useFakeTimers(); vi.setSystemTime(expiresAt);
    await expect(dev.mutation(heartbeat, { workerId })).rejects.toThrow("WORKER_UNAVAILABLE");
  });
  it("counts worker lifecycle records as non-empty team data", async () => {
    const { owner, expiresAt } = await setup();
    const teamId = await owner.mutation(api.teams.create, { name: "Worker-only synthetic team" });
    const workerId = await owner.mutation(register, { teamId, expiresAt, maxRuns: 1 });
    await owner.mutation(stop, { workerId });
    expect(await owner.query(api.teams.deletionContext, { teamId })).toMatchObject({ canDelete: false, blockers: ["workers"] });
  });
});
