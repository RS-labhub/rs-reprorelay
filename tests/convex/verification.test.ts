/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
const actions = [{ kind: "click" as const, selector: '[data-testid="apply"]' }, { kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }];
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const viewer = t.withIdentity({ subject: "user_viewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic verification team" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_developer", role: "developer" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_viewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic mismatch", description: "Synthetic local records, not a live run." });
  const sourceRunId = await developer.mutation(api.runs.request, { reportId, path: "/buggy", actions });
  await owner.mutation(api.runs.approve, { runId: sourceRunId });
  await developer.mutation(api.runs.claimNext, { teamId });
  await developer.mutation(api.runs.complete, { runId: sourceRunId, result: { assertions: [{ step: 1, passed: false }] } });
  const read = (verificationId?: typeof sourceRunId) => owner.query(api.verification.context, { teamId, runId: sourceRunId, ...(verificationId ? { verificationId } : {}) });
  const snapshot = (await read()).source!;
  const args = { teamId, sourceRunId, fixedPath: "/fixed", reviewedAsNewRun: true, expectedSource: snapshot };
  const request = () => developer.mutation(api.verification.request, args);
  return { t, owner, developer, viewer, outsider, teamId, targetId, reportId, sourceRunId, read, args, request };
}
afterEach(() => vi.restoreAllMocks());

describe("verification authorization and immutable relationships", () => {
  it("denies anonymous, nonmember and forged-role reads and requests", async () => {
    const { t, outsider, viewer, teamId, sourceRunId, args } = await setup();
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.verification.context, { teamId, runId: sourceRunId })).rejects.toThrow(code);
      await expect(client.mutation(api.verification.request, args)).rejects.toThrow(code);
    }
    expect((await viewer.query(api.verification.context, { teamId, runId: sourceRunId })).canRequest).toBe(false);
    await expect(viewer.mutation(api.verification.request, args)).rejects.toThrow("FORBIDDEN");
  });
  it("binds team, source, selected verification and report/target joins", async () => {
    const { t, owner, outsider, developer, teamId, sourceRunId, args, read, reportId } = await setup();
    const foreignTeam = await outsider.mutation(api.teams.create, { name: "Other verification team" });
    await expect(outsider.query(api.verification.context, { teamId: foreignTeam, runId: sourceRunId })).rejects.toThrow("NOT_FOUND");
    await expect(outsider.mutation(api.verification.request, { ...args, teamId: foreignTeam })).rejects.toThrow("NOT_FOUND");
    const unrelated = await developer.mutation(api.runs.request, { reportId, path: "/other", actions });
    await expect(owner.query(api.verification.context, { teamId, runId: sourceRunId, verificationId: unrelated })).rejects.toThrow("NOT_FOUND");
    await t.run(async (ctx) => { await ctx.db.patch("reports", reportId, { teamId: foreignTeam }); });
    expect((await read()).source).toBeNull();
    await expect(developer.mutation(api.verification.request, args)).rejects.toThrow("INVALID_VERIFICATION_CONTEXT");
  });
  it("requires an explicit source snapshot and attestation, not arbitrary rewritten actions or origins", async () => {
    const { developer, args } = await setup();
    await expect(developer.mutation(api.verification.request, { ...args, reviewedAsNewRun: false })).rejects.toThrow("EXPLICIT_VERIFICATION_REVIEW_REQUIRED");
    await expect(developer.mutation(api.verification.request, { ...args, expectedSource: { ...args.expectedSource, result: { assertions: [{ step: 1, passed: true }] } } })).rejects.toThrow("VERIFICATION_CHANGED");
    await expect(developer.mutation(api.verification.request, { ...args, fixedPath: "https://other.dev/" })).rejects.toThrow();
    await expect(developer.mutation(api.verification.request, { ...args, actions: [] } as typeof args)).rejects.toThrow();
  });
  it("copies the exact actions and creates only an awaiting-approval child without changing the original", async () => {
    const { t, owner, developer, sourceRunId, args, request, read } = await setup();
    const before = await t.run(async (ctx) => ctx.db.get("runs", sourceRunId));
    const id = await request();
    const child = await developer.query(api.runs.get, { runId: id });
    expect(child).toMatchObject({ reportId: before!.reportId, targetId: before!.targetId, plan: { ...before!.plan, path: "/fixed" }, status: "awaiting_approval", verification: { sourceRunId } });
    expect(child.approvedBy).toBeUndefined(); expect(child.claimedBy).toBeUndefined(); expect(child.result).toBeUndefined();
    expect(await t.run(async (ctx) => ctx.db.get("runs", sourceRunId))).toEqual(before);
    expect((await read(id)).comparison?.kind).toBe("pending");
    await expect(developer.mutation(api.runs.approve, { runId: id })).rejects.toThrow("FORBIDDEN");
    const ownId = await owner.mutation(api.verification.request, args);
    await expect(owner.mutation(api.runs.approve, { runId: ownId })).rejects.toThrow("INDEPENDENT_APPROVAL_REQUIRED");
  });
  it("rejects changed, passed, malformed, unapproved or nested source runs", async () => {
    for (const patch of [{ result: { assertions: [{ step: 1, passed: true }] } }, { result: { assertions: [] } }, { approvedBy: "user_developer" }, { status: "failed" as const }]) {
      const { t, developer, sourceRunId, args } = await setup();
      await t.run(async (ctx) => { await ctx.db.patch("runs", sourceRunId, patch); });
      await expect(developer.mutation(api.verification.request, args)).rejects.toThrow();
    }
    const { developer, teamId, args, request } = await setup();
    const child = await request();
    await expect(developer.mutation(api.verification.request, { ...args, sourceRunId: child })).rejects.toThrow("INVALID_VERIFICATION_CONTEXT");
    expect((await developer.query(api.verification.context, { teamId, runId: child })).canRequest).toBe(false);
  });
  it("rechecks disabled targets and revoked/degraded requester membership", async () => {
    const { owner, developer, args, teamId, targetId, read } = await setup();
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    expect((await read()).canRequest).toBe(false);
    await expect(developer.mutation(api.verification.request, args)).rejects.toThrow("TARGET_DISABLED");
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_developer", role: "viewer" });
    await expect(developer.mutation(api.verification.request, args)).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_developer" });
    await expect(developer.query(api.verification.context, { teamId, runId: args.sourceRunId })).rejects.toThrow("FORBIDDEN");
  });
});

describe("verification evidence, lifecycle and bounded reads", () => {
  it("derives verified assertions only after new independent approval and successful recorded completion", async () => {
    const { owner, developer, teamId, request, read } = await setup();
    const id = await request();
    await owner.mutation(api.runs.approve, { runId: id });
    expect((await read(id)).comparison?.kind).toBe("pending");
    expect((await developer.mutation(api.runs.claimNext, { teamId }))?._id).toBe(id);
    await developer.mutation(api.runs.complete, { runId: id, result: { assertions: [{ step: 1, passed: true }] } });
    const comparison = (await read(id)).comparison!;
    expect(comparison.kind).toBe("verified");
    expect(comparison.rows).toEqual([{ step: 1, selector: '[data-testid="total"]', expected: "$78", originalPassed: false, verificationPassed: true }]);
    expect((await read()).entries[0].runId).toBe(id);
  });
  it("distinguishes mismatches, execution/cleanup/expiry failures and cancellation without inventing verification", async () => {
    for (const outcome of ["mismatch", "execution_failed", "cleanup_failed", "lease_expired", "cancelled"] as const) {
      const { t, owner, developer, teamId, request, read } = await setup();
      const id = await request();
      if (outcome === "cancelled") await owner.mutation(api.runs.cancel, { runId: id });
      else {
        await owner.mutation(api.runs.approve, { runId: id });
        await developer.mutation(api.runs.claimNext, { teamId });
        if (outcome === "mismatch") await developer.mutation(api.runs.complete, { runId: id, result: { assertions: [{ step: 1, passed: false }] } });
        else if (outcome === "lease_expired") {
          await t.run(async (ctx) => { await ctx.db.patch("runs", id, { leaseUntil: Date.now() - 1 }); });
          await owner.mutation(api.runs.expire, { runId: id });
        } else await developer.mutation(api.runs.fail, { runId: id, failureCode: outcome });
      }
      expect((await read(id)).comparison?.kind).toBe(outcome);
    }
  });
  it("rejects a stale source before approval, skips it at claim and refuses stale completion", async () => {
    for (const boundary of ["approve", "claim", "complete"]) {
      const { t, owner, developer, teamId, sourceRunId, request, read } = await setup();
      const id = await request();
      if (boundary !== "approve") await owner.mutation(api.runs.approve, { runId: id });
      if (boundary === "complete") await developer.mutation(api.runs.claimNext, { teamId });
      await t.run(async (ctx) => { await ctx.db.patch("runs", sourceRunId, { plan: { ...((await ctx.db.get("runs", sourceRunId))!.plan), path: "/changed" } }); });
      if (boundary === "approve") await expect(owner.mutation(api.runs.approve, { runId: id })).rejects.toThrow("VERIFICATION_CHANGED");
      if (boundary === "claim") expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
      if (boundary === "complete") await expect(developer.mutation(api.runs.complete, { runId: id, result: { assertions: [{ step: 1, passed: true }] } })).rejects.toThrow("VERIFICATION_CHANGED");
      expect((await read(id)).comparison?.kind).toBe("unavailable");
    }
  });
  it("withholds verification for forged approval metadata, changed actions and invalid assertion sets", async () => {
    for (const patch of [{ approvedBy: "user_developer" }, { result: { assertions: [] } }, { failureCode: "cleanup_failed" as const }]) {
      const { t, owner, developer, teamId, request, read } = await setup();
      const id = await request();
      await owner.mutation(api.runs.approve, { runId: id }); await developer.mutation(api.runs.claimNext, { teamId });
      await developer.mutation(api.runs.complete, { runId: id, result: { assertions: [{ step: 1, passed: true }] } });
      await t.run(async (ctx) => { await ctx.db.patch("runs", id, patch); });
      expect((await read(id)).comparison?.kind).toBe("unavailable");
    }
    const { t, owner, request, read } = await setup();
    const id = await request();
    await t.run(async (ctx) => { const run = (await ctx.db.get("runs", id))!; await ctx.db.patch("runs", id, { plan: { ...run.plan, actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$58" }] } }); });
    await expect(owner.mutation(api.runs.approve, { runId: id })).rejects.toThrow("INVALID_VERIFICATION_CONTEXT");
    expect((await read(id)).comparison?.rows).toEqual([]);
  });
  it("bounds related windows, preserves separately selected comparison and performs read-only queries", async () => {
    const { t, teamId, sourceRunId, request, read } = await setup();
    const id = await request();
    await t.run(async (ctx) => { const { _id, _creationTime, ...run } = (await ctx.db.get("runs", id))!; void _id; void _creationTime; for (let i = 0; i < 22; i++) await ctx.db.insert("runs", run); });
    const before = await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect());
    const data = await read(id);
    expect(data.entries).toHaveLength(20); expect(data.hasMore).toBe(true);
    expect(data.comparison?.runId).toBe(id); expect(data.sourceRunId).toBe(sourceRunId);
    expect(await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect())).toEqual(before);
  });
  it("rolls back request creation when its audit fails", async () => {
    const { t, teamId, request, read } = await setup();
    vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(request()).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    expect((await read()).entries).toEqual([]);
    expect((await t.run(async (ctx) => ctx.db.query("runs").withIndex("by_team_status", (q) => q.eq("teamId", teamId).eq("status", "awaiting_approval")).collect()))).toEqual([]);
  });
  it("rejects selected children from another team and exposes the new relationship in queue and run inspection", async () => {
    const { t, owner, outsider, teamId, sourceRunId, request, read } = await setup();
    const id = await request();
    const queue = await owner.query(api.runs.queue, { teamId });
    expect(queue.awaiting[0]).toMatchObject({ runId: id, canApprove: true, verificationSourceRunId: sourceRunId });
    const inspected = await owner.query(api.runs.inspect, { teamId, runId: id });
    expect(inspected.run.verificationSourceRunId).toBe(sourceRunId);
    expect(inspected.events.map((event) => event.kind)).toContain("verification.requested");
    expect(inspected.omittedEvents).toBe(false);
    const foreignTeam = await outsider.mutation(api.teams.create, { name: "Foreign verification" });
    await t.run(async (ctx) => { await ctx.db.patch("runs", id, { teamId: foreignTeam }); });
    await expect(read(id)).rejects.toThrow("NOT_FOUND");
  });
  it("withholds queued plans when the source changes and still permits safe preclaim cancellation", async () => {
    const { t, owner, teamId, reportId, request } = await setup();
    const id = await request();
    await t.run(async (ctx) => { await ctx.db.patch("reports", reportId, { description: "Changed report context." }); });
    const queue = await owner.query(api.runs.queue, { teamId });
    expect(queue.awaiting[0]).toMatchObject({ plan: null, canApprove: false, canCancel: true, approvalBlock: "invalid_context" });
    await owner.mutation(api.runs.cancel, { runId: id });
  });
});
