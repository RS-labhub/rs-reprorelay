/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();

const modules = import.meta.glob("../../convex/**/*.ts");
const actions = [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }];
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const developer = t.withIdentity({ subject: "user_developer" });
  const viewer = t.withIdentity({ subject: "user_viewer" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic report team" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_developer", role: "developer" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_viewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Authorized synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "Synthetic discount report", description: "Expected one discount, observed two." });
  return { t, owner, developer, viewer, teamId, targetId, reportId };
}

describe("report intake and immutable-plan request contracts", () => {
  it("denies anonymous, nonmember, viewer writes and forged cross-team child access", async () => {
    const { t, owner, viewer, teamId, targetId, reportId } = await setup();
    const outsider = t.withIdentity({ subject: "user_outsider", role: "owner" });
    await outsider.mutation(api.teams.create, { name: "Unrelated team" });
    for (const [client, code] of [[t, "UNAUTHENTICATED"], [outsider, "FORBIDDEN"], [viewer, "FORBIDDEN"]] as const) {
      await expect(client.mutation(api.reports.create, { teamId, targetId, title: "Denied", description: "Denied" })).rejects.toThrow(code);
      await expect(client.mutation(api.runs.request, { reportId, path: "/", actions })).rejects.toThrow(code);
    }
    for (const client of [t, outsider]) {
      await expect(client.query(api.reports.list, { teamId })).rejects.toThrow();
      await expect(client.query(api.reports.get, { reportId })).rejects.toThrow();
    }
    const other = await owner.mutation(api.teams.create, { name: "Other owned team" });
    await expect(owner.mutation(api.reports.create, { teamId: other, targetId, title: "Forged", description: "Cross-team target" })).rejects.toThrow("INVALID_TARGET");
  });
  it("rechecks target availability and current database membership at report and plan submission", async () => {
    const { owner, developer, teamId, targetId, reportId } = await setup();
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    await expect(developer.mutation(api.reports.create, { teamId, targetId, title: "Disabled", description: "Disabled" })).rejects.toThrow("INVALID_TARGET");
    await expect(developer.mutation(api.runs.request, { reportId, path: "/", actions })).rejects.toThrow("TARGET_DISABLED");
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: true });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_developer", role: "viewer" });
    await expect(developer.mutation(api.runs.request, { reportId, path: "/", actions })).rejects.toThrow("FORBIDDEN");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_developer" });
    await expect(developer.query(api.reports.get, { reportId })).rejects.toThrow("FORBIDDEN");
  });
  it("rejects unbounded paths/actions/text and incomplete assertions without creating runs or audit events", async () => {
    const { owner, developer, teamId, reportId } = await setup();
    const before = await owner.query(api.teams.events, { teamId });
    for (const path of ["https://other.reprorelay.dev", "//other", "/?q=1", "/%2fsecret", "/" + "a".repeat(300)]) await expect(developer.mutation(api.runs.request, { reportId, path, actions })).rejects.toThrow();
    for (const invalid of [[], Array.from({ length: 13 }, () => actions[0]), [{ kind: "click" as const, selector: '[data-testid="submit"]' }], [{ ...actions[0], selector: "body" }], [{ ...actions[0], expected: "" }], [{ ...actions[0], expected: "x".repeat(301) }]]) await expect(developer.mutation(api.runs.request, { reportId, path: "/", actions: invalid })).rejects.toThrow();
    expect((await developer.query(api.reports.get, { reportId })).runs).toEqual([]);
    expect(await owner.query(api.teams.events, { teamId })).toEqual(before);
  });
  it("stores exact ordered plans awaiting independent approval, never queued by report intake", async () => {
    const { owner, developer, viewer, teamId, targetId, reportId } = await setup();
    const draft = [{ kind: "click" as const, selector: '[data-testid="discount"]' }, ...actions.map((step) => ({ ...step }))];
    const runId = await developer.mutation(api.runs.request, { reportId, path: "/checkout", actions: draft });
    draft[1].selector = '[data-testid="changed"]';
    const snapshot = (await viewer.query(api.reports.get, { reportId })).runs[0];
    expect(snapshot).toMatchObject({ _id: runId, teamId, targetId, reportId, status: "awaiting_approval", requestedBy: "user_developer", plan: { version: 1, origin: "https://fixture.reprorelay.dev", path: "/checkout", actions: [{ kind: "click", selector: '[data-testid="discount"]' }, actions[0]] } });
    expect(snapshot.approvedBy).toBeUndefined();
    expect(await developer.mutation(api.runs.claimNext, { teamId })).toBeNull();
    const ownRun = await owner.mutation(api.runs.request, { reportId, path: "/", actions });
    await expect(owner.mutation(api.runs.approve, { runId: ownRun })).rejects.toThrow("INDEPENDENT_APPROVAL_REQUIRED");
    const events = await owner.query(api.teams.events, { teamId });
    expect(events.filter((event) => event.kind === "run.requested")).toHaveLength(2);
    expect(events.some((event) => event.kind === "run.claimed" || event.kind === "run.approved")).toBe(false);
  });
  it("bounds and trims report text, keeping report contents inert", async () => {
    const { developer, teamId, targetId } = await setup();
    for (const [title, description] of [[" ", "Description"], ["x".repeat(161), "Description"], ["Title", " "], ["Title", "x".repeat(4001)]]) await expect(developer.mutation(api.reports.create, { teamId, targetId, title, description })).rejects.toThrow();
    const reportId = await developer.mutation(api.reports.create, { teamId, targetId, title: "  Literal <tag>  ", description: "  Display this as plain text.  " });
    expect((await developer.query(api.reports.get, { reportId })).report).toMatchObject({ title: "Literal <tag>", description: "Display this as plain text." });
  });
});
