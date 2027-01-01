import { describe, expect, it } from "vitest";
import { deliveryArguments, deliveryIssue, notificationWriteGate } from "../live/notification-acceptance";

const entry = (id: string) => ({ id, runId: "run1", kind: "execution_failed", recordedAt: 40, read: false });
const fixture = () => ({
  teamId: "team1", runId: "run1", subjects: ["author", "approver"],
  run: { _id: "run1", teamId: "team1", reportId: "report1", targetId: "target1", status: "failed", requestedBy: "author", approvedBy: "approver", approvedAt: 20, claimedBy: "author", completedAt: 40 },
  report: { _id: "report1", teamId: "team1", targetId: "target1", createdBy: "author" },
  inspection: { run: { runId: "run1", teamId: "team1", status: "failed", plan: {}, report: {}, target: {}, observation: { kind: "execution_failed" } }, events: [
    { kind: "run.requested", actor: "author", at: 10 }, { kind: "run.approved", actor: "approver", at: 20 },
    { kind: "run.claimed", actor: "author", at: 30 }, { kind: "run.failed", actor: "author", at: 40 },
  ] },
  inboxes: [[entry("item1")], [entry("item2")]],
});

describe("live notification acceptance approval boundary", () => {
  it("allows a read-only preflight without notification mutation permission", () => {
    expect(deliveryArguments(["--delivery-preflight"], {})).toEqual({ mode: "preflight" });
  });

  it("rejects absent approval, ambiguous modes and missing exact scope before opening a browser", () => {
    for (const [args, env] of [
      [["--delivery"], {}],
      [["--delivery"], { REPRORELAY_LIVE_NOTIFICATION_DELIVERY_APPROVED: "true" }],
      [["--delivery", "--delivery-preflight"], {}],
      [["--unknown"], {}],
    ] as const) expect(() => deliveryArguments([...args], env)).toThrow("Delivery configuration not authorized");
  });

  it("binds write acceptance to the operator-selected team and run", () => {
    expect(deliveryArguments(["--delivery"], { REPRORELAY_LIVE_NOTIFICATION_DELIVERY_APPROVED: "true", REPRORELAY_NOTIFICATION_TEAM_ID: "team1", REPRORELAY_NOTIFICATION_RUN_ID: "run1" })).toEqual({ mode: "delivery", teamId: "team1", runId: "run1" });
    expect(deliveryArguments([], {})).toEqual({ mode: "reads" });
  });
});

describe("one-use browser notification write permission", () => {
  const frame = (overrides = {}) => ({ type: "Mutation", udfPath: "notifications:setRead", args: [{ teamId: "team1", notificationId: "item1", read: true }], ...overrides });

  it("rejects incidental writes and consumes the exact permission once", () => {
    const gate = notificationWriteGate();
    expect(gate.allow(frame())).toBe(false);
    gate.arm({ teamId: "team1", notificationId: "item1", read: true });
    expect(gate.allow(frame())).toBe(true);
    expect(gate.allow(frame())).toBe(false);
  });

  it.each([
    { type: "Action" }, { udfPath: "runs:fail" }, { componentPath: "another-component" }, { args: [] }, { args: [{ teamId: "other", notificationId: "item1", read: true }] },
    { args: [{ teamId: "team1", notificationId: "other", read: true }] }, { args: [{ teamId: "team1", notificationId: "item1", read: false }] },
    { args: [{ teamId: "team1", notificationId: "item1", read: true, subject: "forged" }] },
  ])("rejects mismatched or expanded writes and clears the pending permission: %j", override => {
    const gate = notificationWriteGate();
    gate.arm({ teamId: "team1", notificationId: "item1", read: true });
    expect(gate.allow(frame(override))).toBe(false);
    expect(gate.allow(frame())).toBe(false);
  });

  it("will not overwrite a pending permission or allow a third write", () => {
    const gate = notificationWriteGate();
    const args = { teamId: "team1", notificationId: "item1", read: true };
    gate.arm(args);
    expect(() => gate.arm(args)).toThrow("Notification write boundary");
    expect(gate.allow(frame())).toBe(true);
    gate.arm({ ...args, read: false });
    expect(gate.allow(frame({ args: [{ ...args, read: false }] }))).toBe(true);
    expect(() => gate.arm(args)).toThrow("Notification write boundary");
  });
});

describe("real notification delivery evidence", () => {
  it("accepts exactly one unread item for the shared author/requester and independent approver", () => {
    expect(deliveryIssue(fixture())).toEqual({ kind: "execution_failed", notificationIds: ["item1", "item2"] });
  });

  it.each(["assertion_mismatch", "lease_expired"])("accepts a genuine recorded %s without inferring it from a clock", kind => {
    const data = fixture();
    data.run.status = data.inspection.run.status = kind === "assertion_mismatch" ? "completed" : "failed";
    data.inspection.run.observation.kind = kind;
    for (const inbox of data.inboxes) inbox[0].kind = kind;
    data.inspection.events[3].kind = kind === "assertion_mismatch" ? "run.completed" : "run.expired";
    if (kind === "lease_expired") data.inspection.events[3].actor = "approver";
    expect(deliveryIssue(data).kind).toBe(kind);
  });

  it.each([
    (data: ReturnType<typeof fixture>) => { data.inboxes = [[], []]; },
    (data: ReturnType<typeof fixture>) => { data.subjects[1] = "author"; },
    (data: ReturnType<typeof fixture>) => { data.run.approvedBy = "author"; },
    (data: ReturnType<typeof fixture>) => { data.report.createdBy = "unrelated"; },
    (data: ReturnType<typeof fixture>) => { data.run.teamId = "foreign"; },
    (data: ReturnType<typeof fixture>) => { data.report.targetId = "foreign"; },
    (data: ReturnType<typeof fixture>) => { data.inspection.run.plan = null as unknown as object; },
    (data: ReturnType<typeof fixture>) => { data.inspection.run.observation.kind = "assertions_passed"; },
    (data: ReturnType<typeof fixture>) => { data.inboxes[0].push(entry("duplicate")); },
    (data: ReturnType<typeof fixture>) => { data.inboxes[1][0].id = "item1"; },
    (data: ReturnType<typeof fixture>) => { data.inboxes[0][0].read = true; },
    (data: ReturnType<typeof fixture>) => { data.inboxes[1][0].recordedAt = 0; },
    (data: ReturnType<typeof fixture>) => { data.inspection.events.splice(2, 1); },
    (data: ReturnType<typeof fixture>) => { data.inspection.events[1].actor = "author"; },
    (data: ReturnType<typeof fixture>) => { data.inspection.events[3].at = 15; },
  ])("withholds acceptance for absent, duplicate, foreign or unproven observations (%#)", alter => {
    const data = fixture(); alter(data);
    expect(() => deliveryIssue(data)).toThrow("Real notification delivery prerequisites not met");
  });
});
