/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import { notifyRunIssue } from "../../convex/lib/notifications";
import * as delivery from "../../convex/lib/notifications";
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");
const actions = [{ kind: "assert_text" as const, selector: '[data-testid="panel"]', expected: "Open" }];
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const author = t.withIdentity({ subject: "user_author" });
  const requester = t.withIdentity({ subject: "user_requester" });
  const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic notifications" });
  for (const subject of ["user_author", "user_requester"]) await owner.mutation(api.teams.setMember, { teamId, subject, role: "developer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic panel app", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await author.mutation(api.reports.create, { teamId, targetId, title: "Panel stays closed", description: "Synthetic notification test." });
  const runId = await requester.mutation(api.runs.request, { reportId, path: "/panel", actions });
  await owner.mutation(api.runs.approve, { runId });
  await requester.mutation(api.runs.claimNext, { teamId });
  return { t, owner, author, requester, outsider, teamId, targetId, reportId, runId };
}

describe("private issue notification authorization", () => {
  it("denies anonymous and forged-role outsider reads", async () => {
    const { t, outsider, teamId } = await setup();
    await expect(t.query(api.notifications.list, { teamId })).rejects.toThrow("UNAUTHENTICATED");
    await expect(outsider.query(api.notifications.list, { teamId })).rejects.toThrow("FORBIDDEN");
  });

  it("denies changing another recipient's item, even as owner, and foreign team substitution", async () => {
    const { t, owner, author, requester, outsider, teamId, runId } = await setup();
    await requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    const notificationId = (await author.query(api.notifications.list, { teamId })).entries[0].id;
    const otherTeam = await outsider.mutation(api.teams.create, { name: "Other inbox" });
    for (const [client, scope, error] of [[t, teamId, "UNAUTHENTICATED"], [outsider, teamId, "FORBIDDEN"], [owner, teamId, "NOT_FOUND"], [requester, teamId, "NOT_FOUND"], [outsider, otherTeam, "NOT_FOUND"]] as const) {
      await expect(client.mutation(api.notifications.setRead, { teamId: scope, notificationId, read: true })).rejects.toThrow(error);
    }
    expect((await author.query(api.notifications.list, { teamId })).entries[0].read).toBe(false);
  });

  it("denies removed membership and does not resurrect its inbox after rejoining", async () => {
    const { owner, author, requester, teamId, runId } = await setup();
    await requester.mutation(api.runs.fail, { runId, failureCode: "cleanup_failed" });
    const notificationId = (await author.query(api.notifications.list, { teamId })).entries[0].id;
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_author" });
    await expect(author.query(api.notifications.list, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(author.mutation(api.notifications.setRead, { teamId, notificationId, read: true })).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_author", role: "viewer" });
    expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([]);
    await expect(author.mutation(api.notifications.setRead, { teamId, notificationId, read: true })).rejects.toThrow("NOT_FOUND");
  });

  it("denies closed teams and retained memberships", async () => {
    const { t, owner, author, requester, teamId, runId } = await setup();
    await requester.mutation(api.runs.fail, { runId, failureCode: "cleanup_failed" });
    const notificationId = (await author.query(api.notifications.list, { teamId })).entries[0].id;
    await t.run(async ctx => {
      const member = (await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", teamId).eq("subject", "user_author")).unique())!;
      await ctx.db.patch("memberships", member._id, { retainedForDeletion: true });
    });
    await expect(author.query(api.notifications.list, { teamId })).rejects.toThrow("TEAM_DELETED");
    await expect(author.mutation(api.notifications.setRead, { teamId, notificationId, read: true })).rejects.toThrow("TEAM_DELETED");
    await t.run(async ctx => { await ctx.db.patch("teams", teamId, { deletion: { by: "user_owner", at: 1 } }); });
    await expect(owner.query(api.notifications.list, { teamId })).rejects.toThrow("TEAM_DELETED");
  });
});

describe("recorded issue delivery and persistence", () => {
  it("creates one private exact-run item for each selected participant and no unrelated viewer", async () => {
    const { owner, author, requester, outsider, teamId, runId } = await setup();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_outsider", role: "viewer" });
    await requester.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
    for (const client of [owner, author, requester]) {
      const inbox = await client.query(api.notifications.list, { teamId });
      expect(inbox).toMatchObject({ teamId, hasMore: false, omitted: false });
      expect(inbox.entries).toHaveLength(1);
      expect(inbox.entries[0]).toMatchObject({ runId, kind: "assertion_mismatch", reportTitle: "Panel stays closed", targetName: "Synthetic panel app", read: false });
      expect(Object.keys(inbox.entries[0]).sort()).toEqual(["id", "kind", "read", "recordedAt", "reportTitle", "runId", "targetName"].sort());
    }
    expect((await outsider.query(api.notifications.list, { teamId })).entries).toEqual([]);
  });

  it("deduplicates shared participant roles and repeated creation without resetting read state", async () => {
    const { t, owner, author, requester, teamId, runId } = await setup();
    await t.run(async ctx => { await ctx.db.patch("runs", runId, { requestedBy: "user_author" }); });
    await requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    const item = (await author.query(api.notifications.list, { teamId })).entries[0];
    await author.mutation(api.notifications.setRead, { teamId, notificationId: item.id, read: true });
    await t.run(async ctx => { await notifyRunIssue(ctx, (await ctx.db.get("runs", runId))!); });
    expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([{ ...item, read: true }]);
    expect((await owner.query(api.notifications.list, { teamId })).entries).toHaveLength(1);
    expect((await requester.query(api.notifications.list, { teamId })).entries).toEqual([]);
    await expect(requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" })).rejects.toThrow("INVALID_LEASE");
  });

  it.each(["execution_failed", "cleanup_failed", "lease_expired"] as const)("records %s only after the terminal mutation", async failureCode => {
    const { owner, author, requester, teamId, runId } = await setup();
    expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([]);
    await requester.mutation(api.runs.fail, { runId, failureCode });
    const notification = (await author.query(api.notifications.list, { teamId })).entries[0];
    expect(notification).toMatchObject({ runId, kind: failureCode });
    expect(notification.recordedAt).toBe((await owner.query(api.runs.get, { runId })).completedAt);
  });

  it("creates recorded expiry through explicit reconciliation, without inferring it from time", async () => {
    const { t, owner, author, teamId, runId } = await setup();
    await t.run(async ctx => { await ctx.db.patch("runs", runId, { leaseUntil: 1 }); });
    expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([]);
    await owner.mutation(api.runs.expire, { runId });
    expect((await author.query(api.notifications.list, { teamId })).entries[0].kind).toBe("lease_expired");
  });

  it("does not notify passing completions, cancellation or historical issues on reads", async () => {
    const { t, owner, author, requester, teamId, runId, reportId } = await setup();
    await requester.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: true }] } });
    const cancelled = await requester.mutation(api.runs.request, { reportId, path: "/panel", actions });
    await owner.mutation(api.runs.cancel, { runId: cancelled });
    await t.run(async ctx => { await ctx.db.patch("runs", runId, { result: { assertions: [{ step: 0, passed: false }] } }); });
    const events = await owner.query(api.teams.events, { teamId });
    expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([]);
    expect(await owner.query(api.teams.events, { teamId })).toEqual(events);
  });

  it("skips removed participants and includes current viewer participants", async () => {
    const { owner, author, requester, teamId, runId } = await setup();
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_author" });
    await requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_requester", role: "viewer" });
    const item = (await requester.query(api.notifications.list, { teamId })).entries[0];
    await requester.mutation(api.notifications.setRead, { teamId, notificationId: item.id, read: true });
    expect((await requester.query(api.notifications.list, { teamId })).entries[0].read).toBe(true);
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_author", role: "viewer" });
    expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([]);
  });

  it("delivers to a current viewer participant without notifying an unrelated worker", async () => {
    const { t, owner, author, requester, teamId, runId } = await setup();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_author", role: "viewer" });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_worker", role: "developer" });
    await t.run(async ctx => { await ctx.db.patch("runs", runId, { claimedBy: "user_worker" }); });
    const worker = t.withIdentity({ subject: "user_worker" });
    await worker.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    expect((await author.query(api.notifications.list, { teamId })).entries).toHaveLength(1);
    expect((await requester.query(api.notifications.list, { teamId })).entries).toHaveLength(1);
    expect((await worker.query(api.notifications.list, { teamId })).entries).toEqual([]);
  });

  it("persists independent read/unread state and audits real changes only", async () => {
    const { t, owner, author, requester, teamId, runId } = await setup();
    await requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    const item = (await author.query(api.notifications.list, { teamId })).entries[0];
    await author.mutation(api.notifications.setRead, { teamId, notificationId: item.id, read: true });
    await author.mutation(api.notifications.setRead, { teamId, notificationId: item.id, read: true });
    expect((await author.query(api.notifications.list, { teamId })).entries[0].read).toBe(true);
    expect((await t.withIdentity({ subject: "user_author" }).query(api.notifications.list, { teamId })).entries[0].read).toBe(true);
    expect((await owner.query(api.notifications.list, { teamId })).entries[0].read).toBe(false);
    await author.mutation(api.notifications.setRead, { teamId, notificationId: item.id, read: false });
    expect((await author.query(api.notifications.list, { teamId })).entries[0].read).toBe(false);
    const changes = (await owner.query(api.teams.events, { teamId })).filter(event => event.kind.startsWith("notification."));
    expect(changes.map(event => event.kind)).toEqual(["notification.state_changed", "notification.state_changed"]);
    expect(changes.every(event => event.entityId !== item.id && event.entityId !== runId)).toBe(true);
  });

  it("withholds missing or foreign context and rejects state changes against it", async () => {
    const { t, owner, author, requester, outsider, teamId, runId } = await setup();
    await requester.mutation(api.runs.fail, { runId, failureCode: "cleanup_failed" });
    const item = (await author.query(api.notifications.list, { teamId })).entries[0];
    const foreignTeam = await outsider.mutation(api.teams.create, { name: "Foreign" });
    await t.run(async ctx => { await ctx.db.patch("runs", runId, { teamId: foreignTeam }); });
    expect(await author.query(api.notifications.list, { teamId })).toMatchObject({ entries: [], omitted: true });
    await expect(author.mutation(api.notifications.setRead, { teamId, notificationId: item.id, read: true })).rejects.toThrow("NOT_FOUND");
    await t.run(async ctx => { await ctx.db.patch("runs", runId, { teamId }); await ctx.db.delete("runs", runId); });
    expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([]);
    expect((await owner.query(api.notifications.list, { teamId })).entries).toEqual([]);
  });

  it("bounds the inbox to 50 newest rows and discloses older unread items", async () => {
    const { t, author, requester, teamId, runId } = await setup();
    await requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    await t.run(async ctx => {
      const member = (await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", teamId).eq("subject", "user_author")).unique())!;
      const { _id, _creationTime, ...base } = (await ctx.db.get("runs", runId))!;
      void _id; void _creationTime;
      for (let index = 0; index < 51; index++) {
        const nextRunId = await ctx.db.insert("runs", base);
        await ctx.db.insert("notifications", { teamId, recipientMembershipId: member._id, runId: nextRunId, kind: "execution_failed", recordedAt: index + 1, readAt: 1 });
      }
    });
    const inbox = await author.query(api.notifications.list, { teamId });
    expect(inbox.entries).toHaveLength(50);
    expect(inbox.hasMore).toBe(true);
    expect(inbox.entries.every(item => item.read)).toBe(true);
  });

  it("rolls back run state, audit and partial recipient delivery when notification creation fails", async () => {
    const { owner, author, requester, teamId, runId } = await setup();
    const before = await owner.query(api.teams.events, { teamId });
    const original = delivery.notifyRunIssue;
    const failure = vi.spyOn(delivery, "notifyRunIssue").mockImplementationOnce(async (ctx, run) => { await original(ctx, run); throw new Error("Synthetic delivery failure"); });
    try {
      await expect(requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" })).rejects.toThrow("Synthetic delivery failure");
      expect((await owner.query(api.runs.get, { runId })).status).toBe("running");
      expect((await author.query(api.notifications.list, { teamId })).entries).toEqual([]);
      expect(await owner.query(api.teams.events, { teamId })).toEqual(before);
    } finally { failure.mockRestore(); }
  });

  it("rolls back read state if its audit cannot be saved", async () => {
    const { author, requester, teamId, runId } = await setup();
    await requester.mutation(api.runs.fail, { runId, failureCode: "execution_failed" });
    const notificationId = (await author.query(api.notifications.list, { teamId })).entries[0].id;
    const failure = vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("Synthetic audit failure"));
    try {
      await expect(author.mutation(api.notifications.setRead, { teamId, notificationId, read: true })).rejects.toThrow("Synthetic audit failure");
      expect((await author.query(api.notifications.list, { teamId })).entries[0].read).toBe(false);
    } finally { failure.mockRestore(); }
  });
});
