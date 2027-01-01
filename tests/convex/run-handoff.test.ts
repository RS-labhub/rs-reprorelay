/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();

const modules = import.meta.glob("../../convex/**/*.ts");
const NOW = Date.now() - 60_000;
const actions = [{ kind: "assert_text" as const, selector: '[data-testid="navigation"]', expected: "Open" }];

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_handoffOwner" });
  const developer = t.withIdentity({ subject: "user_handoffDeveloper" });
  const second = t.withIdentity({ subject: "user_handoffSecond" });
  const viewer = t.withIdentity({ subject: "user_handoffViewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_handoffOutsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic exact handoff" });
  for (const subject of ["user_handoffDeveloper", "user_handoffSecond"]) await owner.mutation(api.teams.setMember, { teamId, subject, role: "developer" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_handoffViewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic navigation", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic navigation mismatch", description: "In-memory handoff contract, no browser execution." });
  const request = () => developer.mutation(api.runs.request, { reportId, path: "/", actions });
  const queue = async () => {
    const runId = await request();
    await owner.mutation(api.runs.approve, { runId });
    await t.run(ctx => ctx.db.patch("runs", runId, { approvedAt: NOW }));
    return runId;
  };
  const events = () => t.run(ctx => ctx.db.query("events").withIndex("by_team", q => q.eq("teamId", teamId)).collect());
  return { t, owner, developer, second, viewer, outsider, teamId, targetId, reportId, request, queue, events };
}

describe("exact approved-run handoff", () => {
  it("denies anonymous, forged-role outsiders and removed members before returning run readiness", async () => {
    const { t, owner, developer, outsider, teamId, queue, events } = await setup();
    const runId = await queue();
    const before = await events();
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.runs.execution, { teamId, runId, checkedAt: NOW })).rejects.toThrow(code);
      await expect(client.mutation(api.runs.claimNext, { teamId, runId })).rejects.toThrow(code);
    }
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_handoffDeveloper" });
    await expect(developer.query(api.runs.execution, { teamId, runId, checkedAt: NOW })).rejects.toThrow("FORBIDDEN");
    await expect(developer.mutation(api.runs.claimNext, { teamId, runId })).rejects.toThrow("FORBIDDEN");
    expect((await events()).filter(event => event.kind === "run.claimed")).toEqual([]);
    expect((await events()).filter(event => event.kind.startsWith("run."))).toEqual(before.filter(event => event.kind.startsWith("run.")));
  });

  it("allows current viewers to read a role-blocked status while rejecting their exact claim", async () => {
    const { viewer, teamId, queue, events } = await setup();
    const runId = await queue();
    const before = await events();
    expect(await viewer.query(api.runs.execution, { teamId, runId, checkedAt: NOW })).toEqual({ teamId, runId, status: "queued", block: "role", canExecute: false, checkedAt: NOW });
    await expect(viewer.mutation(api.runs.claimNext, { teamId, runId })).rejects.toThrow("FORBIDDEN");
    expect(await events()).toEqual(before);
  });

  it("rejects foreign and missing exact IDs without falling back to another queued run", async () => {
    const { t, owner, developer, teamId, queue, events } = await setup();
    const runId = await queue();
    const foreignTeam = await owner.mutation(api.teams.create, { name: "Foreign synthetic team" });
    await owner.mutation(api.teams.setMember, { teamId: foreignTeam, subject: "user_handoffDeveloper", role: "developer" });
    for (const client of [owner, developer]) {
      await expect(client.query(api.runs.execution, { teamId: foreignTeam, runId, checkedAt: NOW })).rejects.toThrow("NOT_FOUND");
      await expect(client.mutation(api.runs.claimNext, { teamId: foreignTeam, runId })).rejects.toThrow("NOT_FOUND");
    }
    const missing = await queue();
    await t.run(ctx => ctx.db.delete("runs", missing));
    await expect(developer.query(api.runs.execution, { teamId, runId: missing, checkedAt: NOW })).rejects.toThrow("NOT_FOUND");
    await expect(developer.mutation(api.runs.claimNext, { teamId, runId: missing })).rejects.toThrow("NOT_FOUND");
    expect((await developer.query(api.runs.get, { runId })).status).toBe("queued");
    expect((await events()).some(event => event.kind === "run.claimed")).toBe(false);
  });

  it.each(["pending", "cancelled", "stale", "disabled", "self", "demoted"] as const)("refuses %s exact selection while leaving another eligible run untouched", async kind => {
    const { t, owner, developer, teamId, targetId, queue, request, events } = await setup();
    const selected = kind === "pending" ? await request() : await queue();
    const other = await queue();
    if (kind === "cancelled") await owner.mutation(api.runs.cancel, { runId: selected });
    if (kind === "stale") await t.run(ctx => ctx.db.patch("runs", selected, { approvedAt: NOW - 30 * 60_000 - 1 }));
    if (kind === "disabled") await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    if (kind === "self") await t.run(ctx => ctx.db.patch("runs", selected, { approvedBy: "user_handoffDeveloper" }));
    if (kind === "demoted") await t.run(async ctx => {
      const member = await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", teamId).eq("subject", "user_handoffOwner")).unique();
      await ctx.db.patch("memberships", member!._id, { role: "developer" });
    });
    const blocks = { pending: "approval_required", cancelled: "not_queued", stale: "approval_stale", disabled: "target_disabled", self: "approver_unavailable", demoted: "approver_unavailable" };
    expect(await developer.query(api.runs.execution, { teamId, runId: selected, checkedAt: NOW })).toMatchObject({ block: blocks[kind], canExecute: false });
    expect(await developer.mutation(api.runs.claimNext, { teamId, runId: selected })).toBeNull();
    expect((await developer.query(api.runs.get, { runId: other })).status).toBe("queued");
    expect((await events()).some(event => event.kind === "run.claimed")).toBe(false);
  });

  it.each(["report_missing", "report_team", "report_target", "origin", "plan"] as const)("withholds %s context and never claims it", async kind => {
    const { t, owner, developer, teamId, reportId, targetId, queue } = await setup();
    const runId = await queue();
    const foreignTeam = await owner.mutation(api.teams.create, { name: "Foreign context" });
    const alternateTarget = await owner.mutation(api.targets.register, { teamId, name: "Alternate synthetic", origin: "https://alternate.reprorelay.dev", authorizedToTest: true });
    await t.run(async ctx => {
      if (kind === "report_missing") await ctx.db.delete("reports", reportId);
      if (kind === "report_team") await ctx.db.patch("reports", reportId, { teamId: foreignTeam });
      if (kind === "report_target") await ctx.db.patch("reports", reportId, { targetId: alternateTarget });
      if (kind === "origin") await ctx.db.patch("targets", targetId, { origin: "https://changed.reprorelay.dev" });
      if (kind === "plan") {
        const run = (await ctx.db.get("runs", runId))!;
        await ctx.db.patch("runs", runId, { plan: { ...run.plan, path: "//foreign.reprorelay.dev" } });
      }
    });
    expect(await developer.query(api.runs.execution, { teamId, runId, checkedAt: NOW })).toMatchObject({ block: "invalid_context", canExecute: false });
    expect(await developer.mutation(api.runs.claimNext, { teamId, runId })).toBeNull();
    expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
  });

  it("selects the exact approved run beyond the generic queue window, preserving older requests and plan", async () => {
    const { developer, teamId, queue, events } = await setup();
    const earlier = await queue();
    for (let i = 0; i < 20; i++) await queue();
    const runId = await queue();
    const before = await developer.query(api.runs.get, { runId });
    const beforeEvents = await events();
    expect(await developer.query(api.runs.execution, { teamId, runId, checkedAt: NOW })).toMatchObject({ status: "queued", block: null, canExecute: true });
    expect(await events()).toEqual(beforeEvents);
    const run = await developer.mutation(api.runs.claimNext, { teamId, runId });
    expect(run).toMatchObject({ _id: runId, status: "running", claimedBy: "user_handoffDeveloper", plan: before.plan, approvedAt: before.approvedAt });
    expect(run!.leaseUntil).toBeGreaterThan(NOW + 5 * 60_000);
    expect((await developer.query(api.runs.get, { runId: earlier })).status).toBe("queued");
    expect((await events()).filter(event => event.kind === "run.claimed").map(event => event.entityId)).toEqual([runId]);
    await developer.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
    expect((await developer.query(api.runs.inspect, { teamId, runId })).run.observation.kind).toBe("assertion_mismatch");
  });

  it("keeps a running lease reservation until explicit reconciliation and reports the busy team", async () => {
    const { t, developer, second, teamId, queue } = await setup();
    const running = await queue();
    await developer.mutation(api.runs.claimNext, { teamId, runId: running });
    const next = await queue();
    await t.run(ctx => ctx.db.patch("runs", running, { leaseUntil: NOW - 1 }));
    expect(await second.query(api.runs.execution, { teamId, runId: next, checkedAt: NOW })).toMatchObject({ block: "team_busy", canExecute: false });
    expect(await second.mutation(api.runs.claimNext, { teamId, runId: next })).toBeNull();
    expect(await second.query(api.runs.execution, { teamId, runId: running, checkedAt: NOW })).toMatchObject({ status: "running", block: "not_queued", canExecute: false });
  });

  it("keeps the shared rolling claim cap and admits only one concurrent exact claimant", async () => {
    const { t, developer, second, teamId, queue, events } = await setup();
    const first = await queue(), next = await queue();
    await t.run(async ctx => {
      for (let i = 0; i < 4; i++) await ctx.db.insert("events", { teamId, actor: "synthetic_previous", kind: "run.claimed", entityId: `synthetic_${i}`, at: NOW - 1 });
    });
    const claimed = await Promise.all([developer.mutation(api.runs.claimNext, { teamId, runId: first }), second.mutation(api.runs.claimNext, { teamId, runId: next })]);
    expect(claimed.filter(Boolean)).toHaveLength(1);
    const run = claimed.find(Boolean)!;
    await (run.claimedBy === "user_handoffDeveloper" ? developer : second).mutation(api.runs.fail, { runId: run._id, failureCode: "execution_failed" });
    const waiting = run._id === first ? next : first;
    expect(await developer.query(api.runs.execution, { teamId, runId: waiting, checkedAt: NOW })).toMatchObject({ block: "claim_limit", canExecute: false });
    expect(await developer.mutation(api.runs.claimNext, { teamId, runId: waiting })).toBeNull();
    expect((await events()).filter(event => event.kind === "run.claimed")).toHaveLength(5);
  });

  it("treats query time as advisory and rechecks authoritative freshness and quotas during claim", async () => {
    const { t, developer, teamId, queue } = await setup();
    const runId = await queue();
    await t.run(ctx => ctx.db.patch("runs", runId, { approvedAt: NOW - 30 * 60_000 }));
    expect(await developer.query(api.runs.execution, { teamId, runId, checkedAt: NOW })).toMatchObject({ block: null, checkedAt: NOW });
    expect(await developer.mutation(api.runs.claimNext, { teamId, runId })).toBeNull();
    for (const checkedAt of [NaN, Infinity, -1, NOW + 0.5]) await expect(developer.query(api.runs.execution, { teamId, runId, checkedAt })).rejects.toThrow("INVALID_REQUEST");
    expect((await t.run(ctx => ctx.db.get("runs", runId)))?.status).toBe("queued");
  });
});
