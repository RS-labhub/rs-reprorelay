/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const FRESHNESS = 30 * 60 * 1000;
const actions = [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }];

async function setup() {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const second = t.withIdentity({ subject: "user_second" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic run limits" });
  for (const subject of ["user_developer", "user_second"]) await owner.mutation(api.teams.setMember, { teamId, subject, role: "developer" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_viewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic mismatch", description: "Local in-memory admission tests, not execution evidence." });
  const queue = async () => {
    const runId = await developer.mutation(api.runs.request, { reportId, path: "/", actions });
    await owner.mutation(api.runs.approve, { runId });
    return runId;
  };
  const claims = () => t.run(async ctx => (await ctx.db.query("events").withIndex("by_team", q => q.eq("teamId", teamId)).collect()).filter(event => event.kind === "run.claimed"));
  return { t, owner, developer, second, viewer, outsider, teamId, targetId, reportId, queue, claims };
}
afterEach(() => vi.restoreAllMocks());

describe("team-scoped run admission", () => {
  it("denies anonymous, forged-role viewers, outsiders and removed members before exposing admission state", async () => {
    const { t, owner, developer, viewer, outsider, teamId, queue, claims } = await setup();
    await queue();
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [viewer, "FORBIDDEN"], [outsider, "FORBIDDEN"]] as const) {
      await expect(client.mutation(api.runs.claimNext, { teamId })).rejects.toThrow(code);
    }
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_developer" });
    await expect(developer.mutation(api.runs.claimNext, { teamId })).rejects.toThrow("FORBIDDEN");
    expect(await claims()).toEqual([]);
  });

  it.each(["live", "elapsed", "missing"] as const)("blocks a second run while a %s lease remains in running state", async lease => {
    const { t, developer, second, teamId, queue, claims } = await setup();
    const first = await queue();
    await developer.mutation(api.runs.claimNext, { teamId });
    const next = await queue();
    if (lease !== "live") await t.run(ctx => ctx.db.patch("runs", first, { leaseUntil: lease === "elapsed" ? NOW - 1 : undefined }));
    expect(await second.mutation(api.runs.claimNext, { teamId })).toBeNull();
    expect((await second.query(api.runs.get, { runId: next })).status).toBe("queued");
    expect(await claims()).toHaveLength(1);
  });

  it("admits at most one of two concurrent claims for different queued runs", async () => {
    const { developer, second, teamId, queue, claims } = await setup();
    await queue(); await queue();
    const results = await Promise.all([developer.mutation(api.runs.claimNext, { teamId }), second.mutation(api.runs.claimNext, { teamId })]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await claims()).toHaveLength(1);
  });

  it.each(["completed", "execution_failed", "cleanup_failed", "lease_expired"] as const)("releases concurrency after an explicit %s transition without refunding its claim", async outcome => {
    const { t, owner, developer, teamId, queue, claims } = await setup();
    const first = await queue();
    await developer.mutation(api.runs.claimNext, { teamId });
    const next = await queue();
    if (outcome === "completed") await developer.mutation(api.runs.complete, { runId: first, result: { assertions: [{ step: 0, passed: false }] } });
    else if (outcome === "lease_expired") {
      await t.run(ctx => ctx.db.patch("runs", first, { leaseUntil: NOW - 1 }));
      await owner.mutation(api.runs.expire, { runId: first });
    } else await developer.mutation(api.runs.fail, { runId: first, failureCode: outcome });
    expect((await developer.mutation(api.runs.claimNext, { teamId }))?._id).toBe(next);
    expect(await claims()).toHaveLength(2);
  });

  it("allows five claims across different members, then blocks the sixth with no writes", async () => {
    const { t, developer, second, teamId, queue, claims } = await setup();
    for (let i = 0; i < 5; i++) {
      const runId = await queue();
      const worker = i % 2 ? second : developer;
      expect((await worker.mutation(api.runs.claimNext, { teamId }))?._id).toBe(runId);
      await worker.mutation(api.runs.fail, { runId, failureCode: i % 2 ? "cleanup_failed" : "execution_failed" });
    }
    const sixth = await queue();
    const before = await t.run(ctx => ctx.db.get("runs", sixth));
    expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
    expect(await claims()).toHaveLength(5);
    expect(await t.run(ctx => ctx.db.get("runs", sixth))).toEqual(before);
  });

  it.each([-1, 0, 1])("uses the rolling claim window at its exact lower bound (%i ms)", async offset => {
    const { developer, teamId, queue, claims } = await setup();
    const next = await queue();
    const claimed = await developer.mutation(async ctx => {
      const now = Date.now();
      for (let i = 0; i < 4; i++) await ctx.db.insert("events", { teamId, actor: "synthetic_previous_member", kind: "run.claimed", entityId: `synthetic_${i}`, at: NOW - 1 });
      await ctx.db.insert("events", { teamId, actor: "synthetic_previous_member", kind: "run.claimed", entityId: "synthetic_boundary", at: now - DAY + offset });
      return ctx.runMutation(api.runs.claimNext, { teamId });
    });
    if (offset <= 0) expect(claimed?._id).toBe(next);
    else expect(claimed).toBeNull();
    expect(await claims()).toHaveLength(offset <= 0 ? 6 : 5);
  });

  it("ignores unrelated audit events and foreign-team claims without truncating relevant history", async () => {
    const { t, owner, developer, teamId, queue } = await setup();
    const otherTeam = await owner.mutation(api.teams.create, { name: "Other synthetic team" });
    await t.run(async ctx => {
      for (let i = 0; i < 110; i++) {
        await ctx.db.insert("events", { teamId, actor: "synthetic", kind: "report.created", entityId: `synthetic_${i}`, at: NOW });
        await ctx.db.insert("events", { teamId: otherTeam, actor: "synthetic", kind: "run.claimed", entityId: `synthetic_${i}`, at: NOW });
      }
    });
    const next = await queue();
    expect((await developer.mutation(api.runs.claimNext, { teamId }))?._id).toBe(next);
  });

  it("counts historical claim audits independently of retained run status or actor membership", async () => {
    const { t, developer, teamId, queue } = await setup();
    await queue();
    await t.run(async ctx => {
      for (let i = 0; i < 5; i++) await ctx.db.insert("events", { teamId, actor: "synthetic_departed_member", kind: "run.claimed", entityId: `synthetic_legacy_${i}`, at: NOW - 1000 });
      for (let i = 0; i < 110; i++) await ctx.db.insert("events", { teamId, actor: "synthetic", kind: "other.event", entityId: teamId, at: NOW });
    });
    expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
  });

  it.each([-1, 0, 1])("checks approval freshness at 30 minutes (%i ms)", async offset => {
    const { developer, teamId, queue, claims } = await setup();
    const runId = await queue();
    const claimed = await developer.mutation(async ctx => {
      await ctx.db.patch("runs", runId, { approvedAt: Date.now() - FRESHNESS + offset });
      return ctx.runMutation(api.runs.claimNext, { teamId });
    });
    if (offset >= 0) expect(claimed?._id).toBe(runId);
    else { expect(claimed).toBeNull(); expect(await claims()).toEqual([]); }
  });

  it.each([undefined, NaN, Infinity, NOW + 60_000, -1, NOW - 0.5])("skips missing, future or malformed approval timestamps (%s)", async approvedAt => {
    const { t, developer, teamId, queue, claims } = await setup();
    const runId = await queue();
    await t.run(ctx => ctx.db.patch("runs", runId, { approvedAt }));
    expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
    expect(await claims()).toEqual([]);
  });

  it("skips stale queue entries without consuming budget or silently renewing approval", async () => {
    const { t, developer, teamId, queue, claims } = await setup();
    const stale = await queue();
    await t.run(ctx => ctx.db.patch("runs", stale, { approvedAt: NOW - FRESHNESS - 1 }));
    const fresh = await queue();
    expect((await developer.mutation(api.runs.claimNext, { teamId }))?._id).toBe(fresh);
    expect(await claims()).toHaveLength(1);
    expect(await developer.query(api.runs.get, { runId: stale })).toMatchObject({ status: "queued", approvedAt: NOW - FRESHNESS - 1 });
  });

  it.each(["missing", "self", "demoted", "removed"] as const)("rejects %s approver authority despite a fresh timestamp", async kind => {
    const { t, owner, developer, teamId, queue, claims } = await setup();
    const runId = await queue();
    if (kind === "missing" || kind === "self") await t.run(ctx => ctx.db.patch("runs", runId, kind === "missing" ? { approvedBy: undefined } : { approvedBy: "user_owner", requestedBy: "user_owner" }));
    else {
      await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
      const coOwner = t.withIdentity({ subject: "user_second" });
      if (kind === "demoted") await coOwner.mutation(api.teams.setMember, { teamId, subject: "user_owner", role: "developer" });
      else await coOwner.mutation(api.teams.removeMember, { teamId, subject: "user_owner" });
    }
    expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
    expect(await claims()).toEqual([]);
  });

  it("rolls back the running reservation and quota audit when auditing fails", async () => {
    const { t, developer, teamId, queue, claims } = await setup();
    const runId = await queue();
    vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(developer.mutation(api.runs.claimNext, { teamId })).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    expect(await t.run(ctx => ctx.db.get("runs", runId))).toMatchObject({ status: "queued" });
    expect(await claims()).toEqual([]);
    expect((await developer.mutation(api.runs.claimNext, { teamId }))?._id).toBe(runId);
  });

  it("does not let an owner bypass the quota or a request supply its own policy or clock", async () => {
    const { t, owner, developer, teamId, queue } = await setup();
    await queue();
    await t.run(async ctx => {
      for (let i = 0; i < 5; i++) await ctx.db.insert("events", { teamId, actor: "synthetic", kind: "run.claimed", entityId: `synthetic_${i}`, at: NOW });
    });
    expect(await owner.mutation(api.runs.claimNext, { teamId })).toBeNull();
    for (const extra of [{ now: NOW + DAY }, { maxClaims: 100 }, { ignoreRunning: true }]) {
      await expect(developer.mutation(api.runs.claimNext, { teamId, ...extra } as { teamId: typeof teamId })).rejects.toThrow();
    }
  });

  it("keeps concurrency isolated even when another team has unresolved running work", async () => {
    const { t, owner, developer, teamId, queue } = await setup();
    const runId = await queue();
    const otherTeam = await owner.mutation(api.teams.create, { name: "Foreign running work" });
    await t.run(async ctx => {
      const original = (await ctx.db.get("runs", runId))!;
      const { _id, _creationTime, ...run } = original;
      void _id; void _creationTime;
      await ctx.db.insert("runs", { ...run, teamId: otherTeam, status: "running", claimedBy: "synthetic_foreign_worker", leaseUntil: NOW - 1 });
    });
    expect((await developer.mutation(api.runs.claimNext, { teamId }))?._id).toBe(runId);
  });

  it("admits only one competing claimant when four claims already consumed the rolling quota", async () => {
    const { t, developer, second, teamId, queue, claims } = await setup();
    await queue(); await queue();
    await t.run(async ctx => {
      for (let i = 0; i < 4; i++) await ctx.db.insert("events", { teamId, actor: "synthetic", kind: "run.claimed", entityId: `synthetic_${i}`, at: NOW });
    });
    const results = await Promise.all([developer.mutation(api.runs.claimNext, { teamId }), second.mutation(api.runs.claimNext, { teamId })]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const result = results.find(Boolean)!;
    const worker = result.claimedBy === "user_second" ? second : developer;
    await worker.mutation(api.runs.fail, { runId: result._id, failureCode: "execution_failed" });
    expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
    expect(await claims()).toHaveLength(5);
  });

  it("does not rewrite an already claimed run when its approval later ages past the claim deadline", async () => {
    const { developer, teamId, queue } = await setup();
    const runId = await queue();
    await developer.mutation(async ctx => {
      await ctx.db.patch("runs", runId, { approvedAt: Date.now() - FRESHNESS });
      expect((await ctx.runMutation(api.runs.claimNext, { teamId }))?._id).toBe(runId);
    });
    vi.spyOn(Date, "now").mockReturnValue(NOW + 1000);
    await developer.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: true }] } });
    expect((await developer.query(api.runs.get, { runId })).status).toBe("completed");
  });
});
