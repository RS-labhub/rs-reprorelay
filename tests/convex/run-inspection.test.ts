/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");
const actions = [{ kind: "click" as const, selector: '[data-testid="apply"]' }, { kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }];
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic inspection team" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_viewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await owner.mutation(api.reports.create, { teamId, targetId, title: "Synthetic bug", description: "An inert report." });
  const runId = await owner.mutation(api.runs.request, { reportId, path: "/checkout", actions });
  return { t, owner, viewer, outsider, teamId, targetId, reportId, runId };
}

describe("read-only run inspection authorization", () => {
  it("denies anonymous and nonmember list/detail reads even with forged role claims", async () => {
    const { t, outsider, teamId, runId } = await setup();
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.runs.history, { teamId, status: "awaiting_approval" })).rejects.toThrow(code);
      await expect(client.query(api.runs.inspect, { teamId, runId })).rejects.toThrow(code);
    }
  });
  it("rejects a foreign run paired with an authorized team and rechecks removed membership", async () => {
    const { owner, viewer, outsider, teamId, runId } = await setup();
    const otherTeam = await outsider.mutation(api.teams.create, { name: "Other team" });
    await expect(outsider.query(api.runs.inspect, { teamId: otherTeam, runId })).rejects.toThrow("NOT_FOUND");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_viewer" });
    await expect(viewer.query(api.runs.inspect, { teamId, runId })).rejects.toThrow("FORBIDDEN");
  });
  it("lets viewers inspect without mutating records or audit events", async () => {
    const { owner, viewer, teamId, runId } = await setup();
    const before = await owner.query(api.teams.events, { teamId });
    expect((await viewer.query(api.runs.history, { teamId, status: "awaiting_approval" })).entries[0].runId).toBe(runId);
    const detail = await viewer.query(api.runs.inspect, { teamId, runId });
    expect(detail.run).toMatchObject({ runId, status: "awaiting_approval", observation: { kind: "not_recorded", assertions: null } });
    expect(detail.events.map((event) => event.kind)).toEqual(["run.requested"]);
    expect(await owner.query(api.teams.events, { teamId })).toEqual(before);
    expect((await owner.query(api.runs.get, { runId })).status).toBe("awaiting_approval");
  });
  it("withholds foreign or invalid joined context, plans and assertion data", async () => {
    const { t, viewer, outsider, teamId, runId } = await setup();
    const foreignTeam = await outsider.mutation(api.teams.create, { name: "Foreign team" });
    const foreignTarget = await outsider.mutation(api.targets.register, { teamId: foreignTeam, name: "FOREIGN_TARGET", origin: "https://foreign.reprorelay.dev", authorizedToTest: true });
    const foreignReport = await outsider.mutation(api.reports.create, { teamId: foreignTeam, targetId: foreignTarget, title: "FOREIGN_REPORT", description: "FOREIGN_DESCRIPTION" });
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { targetId: foreignTarget, reportId: foreignReport, status: "completed", result: { assertions: [{ step: 1, passed: true }] } }); });
    const detail = await viewer.query(api.runs.inspect, { teamId, runId });
    expect(detail.run).toMatchObject({ plan: null, target: null, report: null, observation: { kind: "unavailable", assertions: null } });
    expect(JSON.stringify(detail)).not.toMatch(/FOREIGN_|foreign\.reprorelay/);
    expect(JSON.stringify(await viewer.query(api.runs.history, { teamId, status: "completed" }))).not.toMatch(/FOREIGN_|foreign\.reprorelay/);
  });
  it("separates valid assertion mismatch from execution, cleanup and recorded lease expiry", async () => {
    const { t, viewer, teamId, runId } = await setup();
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "completed", result: { assertions: [{ step: 1, passed: false }] } }); });
    expect((await viewer.query(api.runs.inspect, { teamId, runId })).run.observation.kind).toBe("assertion_mismatch");
    for (const failureCode of ["execution_failed", "cleanup_failed", "lease_expired"] as const) {
      await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "failed", failureCode }); });
      expect((await viewer.query(api.runs.inspect, { teamId, runId })).run.observation).toEqual({ kind: failureCode, assertions: null });
    }
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "running", leaseUntil: 1 }); });
    expect((await viewer.query(api.runs.inspect, { teamId, runId })).run.observation.kind).toBe("not_recorded");
  });
  it("does not advertise malformed completed results as passed observations", async () => {
    const { t, viewer, teamId, runId } = await setup();
    for (const assertions of [[], [{ step: 0, passed: true }], [{ step: 1, passed: true }, { step: 1, passed: true }]]) {
      await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { status: "completed", result: { assertions } }); });
      expect((await viewer.query(api.runs.inspect, { teamId, runId })).run.observation).toEqual({ kind: "unavailable", assertions: null });
    }
  });
  it("bounds newest status lists and per-run events independently of unrelated team activity", async () => {
    const { t, viewer, teamId, runId, reportId, targetId } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 52; i++) await ctx.db.insert("runs", { teamId, targetId, reportId, status: "completed", requestedBy: "user_owner", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: `/step-${i}`, actions } });
      for (let i = 0; i < 105; i++) await ctx.db.insert("events", { teamId, entityId: runId, actor: "user_owner", kind: "run.claimed", at: i + 10 });
      for (let i = 0; i < 120; i++) await ctx.db.insert("events", { teamId, entityId: "unrelated", actor: "user_owner", kind: "membership.changed", at: i + 1000 });
    });
    const list = await viewer.query(api.runs.history, { teamId, status: "completed" });
    expect(list.entries).toHaveLength(50);
    expect(list.hasMore).toBe(true);
    expect(list.entries.every((entry) => entry.teamId === teamId && entry.status === "completed")).toBe(true);
    const detail = await viewer.query(api.runs.inspect, { teamId, runId });
    expect(detail.events).toHaveLength(100);
    expect(detail.hasMoreEvents).toBe(true);
    expect(detail.events.every((event) => event.kind.startsWith("run."))).toBe(true);
    expect(detail.events.map((event) => event.at)).toEqual(detail.events.map((event) => event.at).sort((a, b) => a - b));
  });
  it("never includes another team's event with the same entity ID and labels withheld unknown events", async () => {
    const { t, viewer, outsider, teamId, runId } = await setup();
    const foreignTeam = await outsider.mutation(api.teams.create, { name: "Foreign event team" });
    await t.run(async (ctx) => {
      await ctx.db.insert("events", { teamId: foreignTeam, entityId: runId, kind: "run.claimed", actor: "FOREIGN_ACTOR", at: 1000 });
      await ctx.db.insert("events", { teamId, entityId: runId, kind: "unknown-event", actor: "user_owner", at: 1001 });
    });
    const detail = await viewer.query(api.runs.inspect, { teamId, runId });
    expect(detail.omittedEvents).toBe(true);
    expect(JSON.stringify(detail.events)).not.toMatch(/FOREIGN_|unknown-event/);
    expect(detail.events.map((event) => event.kind)).toEqual(["run.requested"]);
  });
  it("preserves valid historical context for a disabled target but withholds invalid persisted plans", async () => {
    const { t, owner, viewer, teamId, targetId, runId } = await setup();
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    const historical = await viewer.query(api.runs.inspect, { teamId, runId });
    expect(historical.run.target?.enabled).toBe(false);
    expect(historical.run.plan?.path).toBe("/checkout");
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "//unsupported", actions }, status: "completed", result: { assertions: [{ step: 1, passed: true }] } }); });
    const invalid = await viewer.query(api.runs.inspect, { teamId, runId });
    expect(invalid.run).toMatchObject({ plan: null, report: null, target: null, observation: { kind: "unavailable", assertions: null } });
  });
});
