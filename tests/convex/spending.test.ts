/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
const priceKey = "REPRORELAY_EXECUTION_PRICE";
const cost = 2_500_000;
const price = (amount = cost, expiresAt = Date.now() + 60_000) => JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: amount, expiresAt });

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const second = t.withIdentity({ subject: "user_second" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic shared spending" });
  for (const subject of ["user_developer", "user_second", "user_viewer"]) await owner.mutation(api.teams.setMember, { teamId, subject, role: subject === "user_viewer" ? "viewer" : "developer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic navigation", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Panel remains closed", description: "Synthetic budget records only." });
  const queue = async (requester = developer) => {
    const runId = await requester.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="panel"]', expected: "Open" }] });
    await owner.mutation(api.runs.approve, { runId });
    return runId;
  };
  const spending = () => owner.query(api.runs.spending, { teamId });
  return { t, owner, developer, second, viewer, outsider, teamId, targetId, reportId, queue, spending };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("shared lifetime five-dollar team spending admission", () => {
  it("blocks claims when pricing is missing before reserving a run", async () => {
    vi.stubEnv(priceKey, undefined);
    const h = await setup(); const runId = await h.queue();
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    expect((await h.developer.query(api.runs.get, { runId })).status).toBe("queued");
  });

  it.each(["", "{}", "not-json", price(0), price(-1), price(0.5), price(NaN), price(Infinity), price(Number.MAX_SAFE_INTEGER + 1), price(cost, 1), JSON.stringify({ profile: "unknown", maximumCostMicros: cost, expiresAt: 4e12 })])("fails closed for invalid or expired price %s", async configured => {
    vi.stubEnv(priceKey, configured);
    const h = await setup(); const runId = await h.queue();
    expect(await h.developer.query(api.runs.execution, { teamId: h.teamId, runId, checkedAt: Date.now() })).toMatchObject({ block: "budget_unavailable", canExecute: false });
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId })).toBeNull();
    expect((await h.spending()).reservedMicros).toBe(0);
  });

  it("uses one allowance across requesters and workers and allows the exact five-dollar boundary", async () => {
    vi.stubEnv(priceKey, price());
    const h = await setup();
    for (const member of [h.developer, h.second]) {
      const runId = await h.queue(member);
      const run = await member.mutation(api.runs.claimNext, { teamId: h.teamId, runId });
      expect(run?.spendingReservation).toMatchObject({ currency: "USD", amountMicros: cost, profile: "anchor-session-v1" });
      await member.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    }
    expect(await h.spending()).toMatchObject({ limitMicros: 5_000_000, reservedMicros: 5_000_000, remainingMicros: 0 });
    const runId = await h.queue();
    expect(await h.owner.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    expect(await h.second.query(api.runs.execution, { teamId: h.teamId, runId, checkedAt: Date.now() })).toMatchObject({ block: "budget_exhausted", canExecute: false });
  });

  it.each(["completed", "execution_failed", "cleanup_failed", "expired"] as const)("never refunds a reservation after %s", async outcome => {
    vi.stubEnv(priceKey, price(5_000_000));
    const h = await setup(); const runId = await h.queue();
    await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId });
    if (outcome === "completed") await h.developer.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
    else if (outcome === "expired") {
      await h.t.run(ctx => ctx.db.patch("runs", runId, { leaseUntil: 1 }));
      await h.owner.mutation(api.runs.expire, { runId });
    } else await h.developer.mutation(api.runs.fail, { runId, failureCode: outcome });
    expect((await h.spending()).remainingMicros).toBe(0);
    await h.queue();
    expect(await h.second.mutation(api.runs.claimNext, { teamId: h.teamId })).toBeNull();
  });

  it("does not reset spending after leaving and rejoining or changing roles", async () => {
    vi.stubEnv(priceKey, price(5_000_000));
    const h = await setup(); const runId = await h.queue();
    await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId });
    await h.developer.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    await h.developer.mutation(api.teams.leave, { teamId: h.teamId, expectedTeamName: "Synthetic shared spending", leaveReviewed: true });
    await h.owner.mutation(api.teams.setMember, { teamId: h.teamId, subject: "user_developer", role: "admin" });
    expect((await h.spending()).remainingMicros).toBe(0);
    const next = await h.queue();
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId: next })).toBeNull();
  });

  it("reserves at most the remaining balance under concurrent claims without double charging", async () => {
    vi.stubEnv(priceKey, price(5_000_000));
    const h = await setup(); await h.queue(); await h.queue();
    const claims = await Promise.all([h.developer.mutation(api.runs.claimNext, { teamId: h.teamId }), h.second.mutation(api.runs.claimNext, { teamId: h.teamId })]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect((await h.spending()).reservedMicros).toBe(5_000_000);
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId })).toBeNull();
    expect((await h.spending()).reservedMicros).toBe(5_000_000);
  });

  it("requires identity and current membership to read balances and denies forged overrides", async () => {
    vi.stubEnv(priceKey, price());
    const h = await setup(); await h.queue();
    for (const [client, error] of [[h.t, "UNAUTHENTICATED"], [h.outsider, "FORBIDDEN"]] as const) await expect(client.query(api.runs.spending, { teamId: h.teamId })).rejects.toThrow(error);
    expect((await h.viewer.query(api.runs.spending, { teamId: h.teamId })).limitMicros).toBe(5_000_000);
    await expect(h.viewer.mutation(api.runs.claimNext, { teamId: h.teamId })).rejects.toThrow("FORBIDDEN");
    for (const extra of [{ maximumCostMicros: 0 }, { limitMicros: 50_000_000 }, { spendingReservedMicros: 0 }]) await expect(h.owner.mutation(api.runs.claimNext, { teamId: h.teamId, ...extra })).rejects.toThrow();
    await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: "user_developer" });
    await expect(h.developer.query(api.runs.spending, { teamId: h.teamId })).rejects.toThrow("FORBIDDEN");
  });

  it.each([undefined, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])("blocks missing or corrupt persisted spending %s", async spendingReservedMicros => {
    vi.stubEnv(priceKey, price());
    const h = await setup(); const runId = await h.queue();
    await h.t.run(ctx => ctx.db.patch("teams", h.teamId, { spendingReservedMicros }));
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    expect(await h.spending()).toMatchObject({ reservedMicros: null, remainingMicros: null });
  });

  it("rechecks increased pricing and server time instead of trusting readiness", async () => {
    vi.stubEnv(priceKey, price(1));
    const h = await setup(); const runId = await h.queue();
    expect((await h.developer.query(api.runs.execution, { teamId: h.teamId, runId, checkedAt: Date.now() })).canExecute).toBe(true);
    vi.stubEnv(priceKey, price(5_000_001));
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    vi.stubEnv(priceKey, price(1, Date.now() - 1));
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    expect((await h.spending()).reservedMicros).toBe(0);
  });

  it("rolls back spending, claim and audit together on a failed transaction", async () => {
    vi.stubEnv(priceKey, price());
    const h = await setup(); const runId = await h.queue();
    vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    expect((await h.spending()).reservedMicros).toBe(0);
    expect(await h.t.run(ctx => ctx.db.get("runs", runId))).toMatchObject({ status: "queued" });
    expect((await h.owner.query(api.teams.events, { teamId: h.teamId })).filter(e => e.kind === "run.claimed")).toEqual([]);
    expect((await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId }))?._id).toBe(runId);
    expect((await h.spending()).reservedMicros).toBe(cost);
  });

  it("keeps balances isolated between teams even for the same executor", async () => {
    vi.stubEnv(priceKey, price(5_000_000));
    const h = await setup(); const first = await h.queue();
    await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId });
    await h.developer.mutation(api.runs.fail, { runId: first, failureCode: "execution_failed" });
    const otherTeam = await h.owner.mutation(api.teams.create, { name: "Other synthetic allowance" });
    await h.owner.mutation(api.teams.setMember, { teamId: otherTeam, subject: "user_developer", role: "developer" });
    const targetId = await h.owner.mutation(api.targets.register, { teamId: otherTeam, name: "Other fixture", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
    const reportId = await h.developer.mutation(api.reports.create, { teamId: otherTeam, targetId, title: "Other panel", description: "Synthetic separate team." });
    const runId = await h.developer.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="panel"]', expected: "Open" }] });
    await h.owner.mutation(api.runs.approve, { runId });
    expect((await h.developer.mutation(api.runs.claimNext, { teamId: otherTeam }))?._id).toBe(runId);
    expect((await h.spending()).reservedMicros).toBe(5_000_000);
    expect((await h.owner.query(api.runs.spending, { teamId: otherTeam })).reservedMicros).toBe(5_000_000);
  });

  it("does not refund spending when the rolling claim window and a calendar month elapse", async () => {
    vi.stubEnv(priceKey, price(5_000_000, 4e12));
    const h = await setup(); const runId = await h.queue();
    await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId });
    await h.developer.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    const later = Date.now() + 40 * 24 * 60 * 60 * 1000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    const next = await h.queue();
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId: next })).toBeNull();
    expect((await h.spending()).remainingMicros).toBe(0);
  });

  it("does not reserve money for an unapproved, stale or cancelled request", async () => {
    vi.stubEnv(priceKey, price());
    const h = await setup(); const stale = await h.queue(); const cancelled = await h.queue();
    await h.developer.mutation(api.runs.request, { reportId: h.reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="panel"]', expected: "Open" }] });
    await h.t.run(ctx => ctx.db.patch("runs", stale, { approvedAt: 1 }));
    await h.owner.mutation(api.runs.cancel, { runId: cancelled });
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId })).toBeNull();
    expect((await h.spending()).reservedMicros).toBe(0);
  });

  it.each([-1, 0, 1])("enforces price expiry at the authoritative transaction boundary (%i ms)", async offset => {
    const h = await setup(); const runId = await h.queue();
    const claimed = await h.developer.mutation(async ctx => {
      vi.stubEnv(priceKey, price(1, Date.now() + offset));
      return ctx.runMutation(api.runs.claimNext, { teamId: h.teamId, runId });
    });
    expect(Boolean(claimed)).toBe(offset > 0);
    expect((await h.spending()).reservedMicros).toBe(offset > 0 ? 1 : 0);
  });

  it("handles one microdollar remaining without rounding or permitting an overrun", async () => {
    vi.stubEnv(priceKey, price(4_999_999));
    const h = await setup(); const runId = await h.queue();
    await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId });
    await h.developer.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    expect((await h.spending()).remainingMicros).toBe(1);
    const next = await h.queue();
    vi.stubEnv(priceKey, price(2));
    expect(await h.second.mutation(api.runs.claimNext, { teamId: h.teamId, runId: next })).toBeNull();
    expect((await h.spending()).remainingMicros).toBe(1);
    vi.stubEnv(priceKey, price(1));
    expect((await h.second.mutation(api.runs.claimNext, { teamId: h.teamId, runId: next }))?._id).toBe(next);
    expect((await h.spending()).reservedMicros).toBe(5_000_000);
  });

  it.each([
    { name: "string cost", value: JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: "1", expiresAt: 4e12 }) },
    { name: "fractional deadline", value: price(1, 4e12 + 0.5) },
    { name: "out-of-range deadline", value: price(1, 8_640_000_000_000_001) },
    { name: "extra policy override", value: JSON.stringify({ profile: "anchor-session-v1", maximumCostMicros: 1, expiresAt: 4e12, limitMicros: 50_000_000 }) },
    { name: "oversized configuration", value: `${price(1, 4e12)}${" ".repeat(1024)}` },
  ])("rejects $name without allocating budget", async ({ value }) => {
    vi.stubEnv(priceKey, value);
    const h = await setup(); const runId = await h.queue();
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    expect((await h.spending()).reservedMicros).toBe(0);
  });

  it("preserves the original reservation when pricing changes or a committed claim response is lost", async () => {
    vi.stubEnv(priceKey, price());
    const h = await setup(); const runId = await h.queue();
    const claimed = await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId });
    const snapshot = claimed!.spendingReservation;
    vi.stubEnv(priceKey, price(1));
    expect(await h.second.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    expect((await h.spending()).reservedMicros).toBe(cost);
    await h.developer.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: true }] } });
    expect((await h.owner.query(api.runs.get, { runId })).spendingReservation).toEqual(snapshot);
    expect((await h.spending()).reservedMicros).toBe(cost);
  });

  it("does not consume budget when an approved target is disabled before claim", async () => {
    vi.stubEnv(priceKey, price());
    const h = await setup(); const runId = await h.queue();
    await h.owner.mutation(api.targets.setEnabled, { targetId: h.targetId, enabled: false });
    expect(await h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).toBeNull();
    expect((await h.spending()).reservedMicros).toBe(0);
  });

  it("denies removed-member claims and reads or claims for a deleted team without charging", async () => {
    vi.stubEnv(priceKey, price());
    const h = await setup(); const runId = await h.queue();
    await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: "user_developer" });
    await expect(h.developer.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).rejects.toThrow("FORBIDDEN");
    expect((await h.spending()).reservedMicros).toBe(0);
    await h.t.run(ctx => ctx.db.patch("teams", h.teamId, { deletion: { by: "user_owner", at: Date.now() } }));
    await expect(h.owner.query(api.runs.spending, { teamId: h.teamId })).rejects.toThrow("TEAM_DELETED");
    await expect(h.second.mutation(api.runs.claimNext, { teamId: h.teamId, runId })).rejects.toThrow("TEAM_DELETED");
    expect((await h.t.run(ctx => ctx.db.get("teams", h.teamId)))!.spendingReservedMicros).toBe(0);
  });
});
