/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
const NOW = 1_800_000_000_000;
async function setup() {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic recovery" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_developer", role: "developer" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_viewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Fixture", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic report", description: "In-memory recovery contracts." });
  const queue = async () => {
    const runId = await developer.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="status"]', expected: "Ready" }] });
    await owner.mutation(api.runs.approve, { runId });
    return runId;
  };
  const runId = await queue();
  await developer.mutation(api.runs.claimNext, { teamId, runId });
  const scope = { teamId, runId };
  const creating = () => developer.mutation(api.recovery.session, { runId, update: { phase: "creating" } });
  const active = async () => { await creating(); await developer.mutation(api.recovery.session, { runId, update: { phase: "created", sessionId: "synthetic-session" } }); };
  const expire = () => t.run(ctx => ctx.db.patch("runs", runId, { leaseUntil: NOW - 1 }));
  return { t, owner, developer, viewer, outsider, teamId, runId, scope, queue, creating, active, expire };
}
afterEach(() => vi.restoreAllMocks());

describe("bounded interrupted-run and orphan-session recovery", () => {
  it.each(["demoted", "removed", "rejoined"] as const)("denies a %s cleanup actor after reservation", async change => {
    const { t, owner, scope, active, expire } = await setup();
    await owner.mutation(api.teams.setMember, { teamId: scope.teamId, subject: "user_admin", role: "admin" });
    const admin = t.withIdentity({ subject: "user_admin", role: "owner" });
    await active(); await expire();
    await admin.mutation(api.recovery.reserveCleanup, scope);
    if (change === "demoted") await owner.mutation(api.teams.setMember, { teamId: scope.teamId, subject: "user_admin", role: "viewer" });
    else {
      await owner.mutation(api.teams.removeMember, { teamId: scope.teamId, subject: "user_admin" });
      if (change === "rejoined") await owner.mutation(api.teams.setMember, { teamId: scope.teamId, subject: "user_admin", role: "viewer" });
    }
    await expect(admin.mutation(api.recovery.finishCleanup, { ...scope, attempt: 1, closed: true })).rejects.toThrow("FORBIDDEN");
    expect(await owner.query(api.recovery.context, scope)).toMatchObject({ state: "active", cleanupAttempts: 1, cleanupUncertain: true });
  });
  it.each(["reserve", "finish", "review"] as const)("rolls back the %s recovery boundary when its audit fails", async boundary => {
    const { t, owner, scope, active, expire } = await setup();
    await active(); await expire();
    if (boundary === "finish") await owner.mutation(api.recovery.reserveCleanup, scope);
    const before = await t.run(ctx => ctx.db.get("runs", scope.runId));
    vi.spyOn(auth, "audit").mockRejectedValue(new Error("synthetic recovery audit failure"));
    const work = boundary === "reserve" ? owner.mutation(api.recovery.reserveCleanup, scope)
      : boundary === "finish" ? owner.mutation(api.recovery.finishCleanup, { ...scope, attempt: 1, closed: true })
      : owner.mutation(api.recovery.confirmAbsent, { ...scope, expectedCreationAt: before!.browserSession!.creationAt, providerAbsenceReviewed: true });
    await expect(work).rejects.toThrow("synthetic recovery audit failure");
    expect(await t.run(ctx => ctx.db.get("runs", scope.runId))).toEqual(before);
  });
  it("rejects an elapsed cleanup acknowledgement before allowing another bounded attempt", async () => {
    const { t, owner, scope, active, expire } = await setup();
    await active(); await expire();
    await owner.mutation(api.recovery.reserveCleanup, scope);
    await t.run(async ctx => { const run = (await ctx.db.get("runs", scope.runId))!; await ctx.db.patch("runs", scope.runId, { browserSession: { ...run.browserSession!, cleanupUntil: NOW } }); });
    await expect(owner.mutation(api.recovery.finishCleanup, { ...scope, attempt: 1, closed: true })).rejects.toThrow("INVALID_STATE");
    expect(await owner.query(api.recovery.context, scope)).toMatchObject({ state: "active", cleanupAttempts: 1 });
    expect(await owner.mutation(api.recovery.reserveCleanup, scope)).toMatchObject({ attempt: 2 });
  });
  it.each(["completed", "failed"] as const)("keeps a %s observation unchanged while resolving its orphan", async status => {
    const { t, owner, scope, active, expire } = await setup();
    await active(); await expire();
    await t.run(ctx => ctx.db.patch("runs", scope.runId, { status, completedAt: NOW - 2, ...(status === "completed" ? { result: { assertions: [{ step: 0, passed: false }] } } : { failureCode: "cleanup_failed" as const }) }));
    const before = await owner.query(api.runs.get, { runId: scope.runId });
    await owner.mutation(api.recovery.reserveCleanup, scope);
    await owner.mutation(api.recovery.finishCleanup, { ...scope, attempt: 1, closed: true });
    expect(await owner.query(api.runs.get, { runId: scope.runId })).toEqual(before);
  });
  it("leaves missing lease metadata blocked for investigation without inventing an expiry", async () => {
    const { t, owner, teamId, runId, scope, active } = await setup();
    await active(); await t.run(ctx => ctx.db.patch("runs", runId, { leaseUntil: undefined }));
    expect(await owner.mutation(api.recovery.reconcileExpired, { teamId })).toEqual({ expired: 0, hasMore: false });
    await expect(owner.mutation(api.recovery.reserveCleanup, scope)).rejects.toThrow("WORKER_ACTIVE");
    expect((await owner.query(api.runs.get, { runId })).status).toBe("running");
  });
  it("denies anonymous, forged-role viewers, outsiders and other claimants", async () => {
    const { t, owner, viewer, outsider, scope, runId } = await setup();
    for (const caller of [t, viewer, outsider]) {
      await expect(caller.mutation(api.recovery.session, { runId, update: { phase: "creating" } })).rejects.toThrow();
      await expect(caller.mutation(api.recovery.reconcileExpired, { teamId: scope.teamId })).rejects.toThrow();
      await expect(caller.mutation(api.recovery.reserveCleanup, scope)).rejects.toThrow();
    }
    await expect(owner.mutation(api.recovery.session, { runId, update: { phase: "creating" } })).rejects.toThrow("INVALID_LEASE");
    await expect(outsider.query(api.recovery.context, scope)).rejects.toThrow("FORBIDDEN");
  });
  it("records intent exactly once and refuses an ID without prior intent", async () => {
    const { developer, runId, creating } = await setup();
    await expect(developer.mutation(api.recovery.session, { runId, update: { phase: "created", sessionId: "fixture" } })).rejects.toThrow("INVALID_STATE");
    await creating();
    await expect(creating()).rejects.toThrow("INVALID_STATE");
    await expect(developer.mutation(api.recovery.session, { runId, update: { phase: "created", sessionId: "https://private.invalid/token" } })).rejects.toThrow("INVALID_REQUEST");
  });
  it("withholds provider identifiers from ordinary run/context reads", async () => {
    const { viewer, runId, scope, active } = await setup();
    await active();
    expect(JSON.stringify(await viewer.query(api.runs.get, { runId }))).not.toContain("synthetic-session");
    expect(await viewer.query(api.recovery.context, scope)).toMatchObject({ state: "active", sessionKnown: true, cleanupAttempts: 0 });
    expect(JSON.stringify(await viewer.query(api.recovery.context, scope))).not.toContain("synthetic-session");
  });
  it("never cleans a live worker or permits unresolved sessions to complete", async () => {
    const { owner, developer, runId, scope, active } = await setup();
    await active();
    await expect(owner.mutation(api.recovery.reserveCleanup, scope)).rejects.toThrow("WORKER_ACTIVE");
    await expect(developer.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: true }] } })).rejects.toThrow("SESSION_UNRESOLVED");
  });
  it("records lease expiry without pretending an unknown session ended or reclaiming its slot", async () => {
    const { owner, developer, teamId, runId, scope, queue, creating, expire } = await setup();
    await creating(); await expire();
    expect(await owner.mutation(api.recovery.reconcileExpired, { teamId })).toMatchObject({ expired: 1, hasMore: false });
    expect(await owner.query(api.runs.get, { runId })).toMatchObject({ status: "failed", failureCode: "lease_expired" });
    await expect(owner.mutation(api.recovery.reserveCleanup, scope)).rejects.toThrow("SESSION_ID_UNKNOWN");
    const next = await queue();
    expect(await developer.mutation(api.runs.claimNext, { teamId, runId: next })).toBeNull();
    expect(await owner.mutation(api.recovery.reconcileExpired, { teamId })).toMatchObject({ expired: 0 });
  });
  it("reserves at most one cleanup concurrently, then acknowledges closure without rewriting failure", async () => {
    const { t, owner, developer, scope, runId, active, expire } = await setup();
    await active(); await expire();
    const attempts = await Promise.allSettled([owner.mutation(api.recovery.reserveCleanup, scope), owner.mutation(api.recovery.reserveCleanup, scope)]);
    expect(attempts.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const reserved = attempts.find(r => r.status === "fulfilled");
    if (reserved?.status !== "fulfilled") throw new Error("Missing synthetic reservation");
    expect(reserved.value).toEqual({ sessionId: "synthetic-session", attempt: 1 });
    await expect(developer.mutation(api.recovery.finishCleanup, { ...scope, attempt: 1, closed: true })).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.recovery.finishCleanup, { ...scope, attempt: 1, closed: true });
    expect(await owner.query(api.runs.get, { runId })).toMatchObject({ status: "failed", failureCode: "lease_expired" });
    expect(await owner.query(api.recovery.context, scope)).toMatchObject({ state: "closed" });
    await expect(owner.mutation(api.recovery.reserveCleanup, scope)).rejects.toThrow("INVALID_STATE");
    expect((await t.run(ctx => ctx.db.query("events").collect())).filter(e => e.kind === "run.expired")).toHaveLength(1);
  });
  it("caps explicit uncertain cleanup attempts at three and rejects stale acknowledgements", async () => {
    const { t, owner, scope, active, expire } = await setup();
    await active(); await expire();
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(await owner.mutation(api.recovery.reserveCleanup, scope)).toMatchObject({ attempt });
      if (attempt > 1) await expect(owner.mutation(api.recovery.finishCleanup, { ...scope, attempt: attempt - 1, closed: true })).rejects.toThrow("INVALID_STATE");
      await owner.mutation(api.recovery.finishCleanup, { ...scope, attempt, closed: false });
    }
    await expect(owner.mutation(api.recovery.reserveCleanup, scope)).rejects.toThrow("CLEANUP_LIMIT");
    expect(await owner.query(api.recovery.context, scope)).toMatchObject({ state: "active", cleanupAttempts: 3, cleanupUncertain: true });
    expect((await t.run(ctx => ctx.db.get("runs", scope.runId)))?.browserSession?.state).toBe("active");
  });
  it("recovers a crashed cleanup reservation after its deadline, without resetting its budget", async () => {
    const { t, owner, scope, active, expire } = await setup();
    await active(); await expire();
    await owner.mutation(api.recovery.reserveCleanup, scope);
    await t.run(async ctx => { const run = (await ctx.db.get("runs", scope.runId))!; await ctx.db.patch("runs", scope.runId, { browserSession: { ...run.browserSession!, cleanupUntil: NOW - 1 } }); });
    expect(await owner.mutation(api.recovery.reserveCleanup, scope)).toMatchObject({ attempt: 2 });
    await expect(owner.mutation(api.recovery.finishCleanup, { ...scope, attempt: 1, closed: true })).rejects.toThrow("INVALID_STATE");
  });
  it("rechecks membership loss and foreign run/team scope at every recovery boundary", async () => {
    const { owner, developer, t, scope, runId, active, expire } = await setup();
    await active(); await expire();
    const foreign = await owner.mutation(api.teams.create, { name: "Other team" });
    await expect(owner.mutation(api.recovery.reserveCleanup, { ...scope, teamId: foreign })).rejects.toThrow("NOT_FOUND");
    await expect(owner.query(api.recovery.context, { ...scope, teamId: foreign })).rejects.toThrow("NOT_FOUND");
    await owner.mutation(api.teams.removeMember, { teamId: scope.teamId, subject: "user_developer" });
    await expect(developer.mutation(api.recovery.session, { runId, update: { phase: "closed" } })).rejects.toThrow("FORBIDDEN");
    await expect(t.query(api.recovery.context, scope)).rejects.toThrow("UNAUTHENTICATED");
  });
  it("rolls intent and expiry back if their audit cannot commit", async () => {
    const { owner, t, runId, teamId, creating, expire } = await setup();
    vi.spyOn(auth, "audit").mockRejectedValue(new Error("synthetic audit failure"));
    await expect(creating()).rejects.toThrow("synthetic audit failure");
    expect((await t.run(ctx => ctx.db.get("runs", runId)))?.browserSession).toBeUndefined();
    await expire();
    await expect(owner.mutation(api.recovery.reconcileExpired, { teamId })).rejects.toThrow("synthetic audit failure");
    expect((await t.run(ctx => ctx.db.get("runs", runId)))?.status).toBe("running");
  });
  it("reconciles at most twenty elapsed leases and leaves live, queued and foreign work untouched", async () => {
    const { t, owner, developer, teamId, runId, queue, expire } = await setup();
    const base = (await t.run(ctx => ctx.db.get("runs", runId)))!;
    await expire();
    for (let i = 0; i < 21; i++) await t.run(ctx => ctx.db.insert("runs", { teamId, reportId: base.reportId, targetId: base.targetId, plan: base.plan, status: "running", requestedBy: "user_developer", claimedBy: "user_developer", leaseUntil: NOW - 1 }));
    const queued = await queue();
    const foreign = await owner.mutation(api.teams.create, { name: "Foreign recovery" });
    const live = await t.run(ctx => ctx.db.insert("runs", { teamId, reportId: base.reportId, targetId: base.targetId, plan: base.plan, status: "running", requestedBy: "user_developer", claimedBy: "user_developer", leaseUntil: NOW + 10_000 }));
    const other = await t.run(ctx => ctx.db.insert("runs", { teamId: foreign, reportId: base.reportId, targetId: base.targetId, plan: base.plan, status: "running", requestedBy: "user_owner", claimedBy: "user_owner", leaseUntil: NOW - 1 }));
    expect(await owner.mutation(api.recovery.reconcileExpired, { teamId })).toEqual({ expired: 20, hasMore: true });
    expect(await owner.mutation(api.recovery.reconcileExpired, { teamId })).toEqual({ expired: 2, hasMore: false });
    expect((await developer.query(api.runs.get, { runId: queued })).status).toBe("queued");
    expect((await developer.query(api.runs.get, { runId: live })).status).toBe("running");
    expect((await owner.query(api.runs.get, { runId: other })).status).toBe("running");
  });
  it("does not overwrite a terminal observation or a different lease through the scheduled expiry guard", async () => {
    const { t, developer, runId } = await setup();
    const run = (await t.run(ctx => ctx.db.get("runs", runId)))!;
    await t.mutation(internal.recovery.expireLease, { runId, leaseUntil: run.leaseUntil! - 1 });
    expect((await developer.query(api.runs.get, { runId })).status).toBe("running");
    await developer.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
    await t.mutation(internal.recovery.expireLease, { runId, leaseUntil: run.leaseUntil! });
    expect(await developer.query(api.runs.get, { runId })).toMatchObject({ status: "completed", result: { assertions: [{ step: 0, passed: false }] } });
  });
  it("records an elapsed scheduled lease exactly once while keeping its orphan session unresolved", async () => {
    const { t, owner, scope, active, expire, runId } = await setup();
    await active(); await expire();
    await t.mutation(internal.recovery.expireLease, { runId, leaseUntil: NOW - 1 });
    await t.mutation(internal.recovery.expireLease, { runId, leaseUntil: NOW - 1 });
    expect(await owner.query(api.runs.get, { runId })).toMatchObject({ status: "failed", failureCode: "lease_expired" });
    expect(await owner.query(api.recovery.context, scope)).toMatchObject({ state: "active", sessionKnown: true });
    expect((await t.run(ctx => ctx.db.query("events").collect())).filter(e => e.kind === "run.expired")).toHaveLength(1);
  });
  it("allows late worker resource observations but refuses them after recovery has reserved cleanup", async () => {
    const { t, owner, developer, scope, runId, creating, expire } = await setup();
    await creating(); await expire();
    await owner.mutation(api.recovery.reconcileExpired, { teamId: scope.teamId });
    await developer.mutation(api.recovery.session, { runId, update: { phase: "created", sessionId: "late-session" } });
    await owner.mutation(api.recovery.reserveCleanup, scope);
    await expect(developer.mutation(api.recovery.session, { runId, update: { phase: "closed" } })).rejects.toThrow("INVALID_STATE");
    expect((await t.run(ctx => ctx.db.get("runs", runId)))?.browserSession?.state).toBe("active");
  });
  it("requires an exact, explicit admin provider review to resolve unknown creation after the lease", async () => {
    const { owner, developer, viewer, scope, creating, expire, queue, teamId } = await setup();
    await creating();
    const creationAt = (await owner.query(api.recovery.context, scope)).creationAt!;
    const args = { ...scope, expectedCreationAt: creationAt, providerAbsenceReviewed: true };
    await expect(owner.mutation(api.recovery.confirmAbsent, args)).rejects.toThrow("WORKER_ACTIVE");
    await expire();
    for (const caller of [developer, viewer]) await expect(caller.mutation(api.recovery.confirmAbsent, args)).rejects.toThrow("FORBIDDEN");
    await expect(owner.mutation(api.recovery.confirmAbsent, { ...args, providerAbsenceReviewed: false })).rejects.toThrow("PROVIDER_REVIEW_REQUIRED");
    await expect(owner.mutation(api.recovery.confirmAbsent, { ...args, expectedCreationAt: creationAt + 1 })).rejects.toThrow("INVALID_STATE");
    await owner.mutation(api.recovery.confirmAbsent, args);
    expect(await owner.query(api.recovery.context, scope)).toMatchObject({ state: "closed", closureSource: "operator_review", status: "failed" });
    await expect(owner.mutation(api.recovery.confirmAbsent, args)).rejects.toThrow("INVALID_STATE");
    const next = await queue();
    expect((await developer.mutation(api.runs.claimNext, { teamId, runId: next }))?._id).toBe(next);
  });
});
