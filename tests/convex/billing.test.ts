/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import type { FunctionReturnType } from "convex/server";

const modules = import.meta.glob("../../convex/**/*.ts");
const reservation = { currency: "USD" as const, amountMicros: 1, profile: "anchor-session-v1" as const, reservedAt: 1000, pricingExpiresAt: 2000 };

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_billingowner" });
  const viewer = t.withIdentity({ subject: "user_billingviewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_billingoutsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic billing" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_billingviewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic navigation", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await owner.mutation(api.reports.create, { teamId, targetId, title: "Panel stays closed", description: "Synthetic billing fixture." });
  const runId = await owner.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="panel"]', expected: "Open" }] });
  await t.run(ctx => ctx.db.patch("runs", runId, { status: "failed", spendingReservation: reservation }));
  return { t, owner, viewer, outsider, teamId, reportId, targetId, runId };
}

describe("read-only billing history", () => {
  it("requires identity and current database membership on every page", async () => {
    const h = await setup();
    for (const [client, error] of [[h.t, "UNAUTHENTICATED"], [h.outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.runs.spendingHistory, { teamId: h.teamId, cursor: null })).rejects.toThrow(error);
    }
    const first = await h.viewer.query(api.runs.spendingHistory, { teamId: h.teamId, cursor: null });
    expect(first.page).toMatchObject([{ runId: h.runId, amountMicros: 1, status: "failed" }]);
    await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: "user_billingviewer" });
    await expect(h.viewer.query(api.runs.spendingHistory, { teamId: h.teamId, cursor: first.continueCursor })).rejects.toThrow("FORBIDDEN");
  });

  it("keeps all pages within the requested team and withholds foreign joined content", async () => {
    const h = await setup();
    const foreignId = await h.outsider.mutation(api.teams.create, { name: "Foreign billing team" });
    await expect(h.viewer.query(api.runs.spendingHistory, { teamId: foreignId, cursor: null })).rejects.toThrow("FORBIDDEN");
    await h.t.run(async ctx => {
      await ctx.db.patch("reports", h.reportId, { teamId: foreignId, title: "Foreign private report" });
      await ctx.db.patch("targets", h.targetId, { teamId: foreignId, name: "Foreign private target" });
    });
    const result = await h.viewer.query(api.runs.spendingHistory, { teamId: h.teamId, cursor: null });
    expect(result.page[0]).toMatchObject({ runId: h.runId, amountMicros: 1, reportTitle: null, targetName: null });
    expect(JSON.stringify(result)).not.toContain("Foreign private");
    expect(JSON.stringify(result)).not.toContain("requestedBy");
    expect(JSON.stringify(result)).not.toContain("expected");
  });

  it("pages through the full history beyond recent-run windows without including unclaimed requests", async () => {
    const h = await setup();
    await h.t.run(async ctx => {
      const original = (await ctx.db.get("runs", h.runId))!;
      const { _id: unusedId, _creationTime: unusedTime, ...run } = original;
      void unusedId; void unusedTime;
      for (let i = 0; i < 60; i++) await ctx.db.insert("runs", { ...run, spendingReservation: i % 3 === 0 ? undefined : reservation });
    });
    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    for (;;) {
      const result: FunctionReturnType<typeof api.runs.spendingHistory> = await h.viewer.query(api.runs.spendingHistory, { teamId: h.teamId, cursor });
      expect(result.teamId).toBe(h.teamId);
      expect(result.page.length).toBeLessThanOrEqual(25);
      for (const row of result.page) { expect(seen.has(row.runId)).toBe(false); seen.add(row.runId); }
      pages++;
      if (result.isDone) break;
      cursor = result.continueCursor;
      expect(pages).toBeLessThan(5);
    }
    expect(pages).toBe(3);
    expect(seen.size).toBe(41);
  });

  it("does not turn invalid reservation amounts or timestamps into zero", async () => {
    const h = await setup();
    await h.t.run(ctx => ctx.db.patch("runs", h.runId, { spendingReservation: { ...reservation, amountMicros: -1, reservedAt: Infinity } }));
    const result = await h.viewer.query(api.runs.spendingHistory, { teamId: h.teamId, cursor: null });
    expect(result.page[0]).toMatchObject({ runId: h.runId, amountMicros: null, reservedAt: null });
    await expect(h.viewer.query(api.runs.spendingHistory, { teamId: h.teamId, cursor: "x".repeat(4097) })).rejects.toThrow("INVALID_REQUEST");
  });
});
