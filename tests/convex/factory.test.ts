/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();

const modules = import.meta.glob("../../convex/**/*.ts");
const identity = (subject: string) => ({ subject, issuer: "https://api.workos.com/" });
const steps = [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }];

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity(identity("user_owner"));
  const admin = t.withIdentity(identity("user_admin"));
  const dev = t.withIdentity(identity("user_dev"));
  const viewer = t.withIdentity(identity("user_viewer"));
  const outsider = t.withIdentity(identity("user_outsider"));
  const teamId = await owner.mutation(api.teams.create, { name: "Factory team" });
  for (const [subject, role] of [["user_admin", "admin"], ["user_dev", "developer"], ["user_viewer", "viewer"]] as const) {
    await owner.mutation(api.teams.setMember, { teamId, subject, role });
  }
  const targetId = await admin.mutation(api.targets.register, { teamId, name: "Owned checkout fixture", origin: "https://checkout.reprorelay.dev", authorizedToTest: true });
  const reportId = await dev.mutation(api.reports.create, { teamId, targetId, title: "Duplicate discount", description: "Two tickets must receive only one $20 discount." });
  return { t, owner, admin, dev, viewer, outsider, teamId, targetId, reportId };
}

describe("team authorization", () => {
  it("denies anonymous and outsider reads, including child-ID lookups", async () => {
    const { t, outsider, teamId, reportId } = await setup();
    await expect(t.query(api.reports.list, { teamId })).rejects.toThrow("UNAUTHENTICATED");
    await expect(outsider.query(api.reports.list, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(outsider.query(api.reports.get, { reportId })).rejects.toThrow("FORBIDDEN");
    await expect(outsider.query(api.teams.members, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(outsider.query(api.teams.events, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(outsider.query(api.targets.list, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(outsider.query(api.proposals.list, { teamId })).rejects.toThrow("FORBIDDEN");
  });
  it("lets viewers read but never submit, claim, register targets or escalate themselves", async () => {
    const { viewer, teamId, targetId } = await setup();
    expect(await viewer.query(api.reports.list, { teamId })).toHaveLength(1);
    await expect(viewer.mutation(api.reports.create, { teamId, targetId, title: "x", description: "x" })).rejects.toThrow("FORBIDDEN");
    await expect(viewer.mutation(api.runs.claimNext, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(viewer.mutation(api.teams.setMember, { teamId, subject: "user_viewer", role: "owner" })).rejects.toThrow("FORBIDDEN");
    await expect(viewer.mutation(api.targets.register, { teamId, name: "x", origin: "https://x.reprorelay.dev", authorizedToTest: true })).rejects.toThrow("FORBIDDEN");
  });
  it("denies admin membership changes and protects the last owner", async () => {
    const { admin, owner, teamId } = await setup();
    await expect(admin.mutation(api.teams.setMember, { teamId, subject: "user_admin", role: "owner" })).rejects.toThrow("FORBIDDEN");
    await expect(owner.mutation(api.teams.setMember, { teamId, subject: "user_owner", role: "viewer" })).rejects.toThrow("LAST_OWNER");
    await expect(owner.mutation(api.teams.removeMember, { teamId, subject: "user_owner" })).rejects.toThrow("LAST_OWNER");
  });
  it("does not trust WorkOS org or owner role claims without a DB membership", async () => {
    const { t, teamId } = await setup();
    const impostor = t.withIdentity({ ...identity("user_impostor"), org_id: "org_fake", role: "owner" });
    await expect(impostor.query(api.reports.list, { teamId })).rejects.toThrow("FORBIDDEN");
  });
  it("rejects cross-team target substitution", async () => {
    const { owner, dev, targetId } = await setup();
    const otherTeam = await owner.mutation(api.teams.create, { name: "Other team" });
    await owner.mutation(api.teams.setMember, { teamId: otherTeam, subject: "user_dev", role: "developer" });
    await expect(dev.mutation(api.reports.create, { teamId: otherTeam, targetId, title: "x", description: "x" })).rejects.toThrow("INVALID_TARGET");
  });
  it("requires test authorization attestation and rejects private targets", async () => {
    const { admin, teamId } = await setup();
    await expect(admin.mutation(api.targets.register, { teamId, name: "x", origin: "https://x.reprorelay.dev", authorizedToTest: false })).rejects.toThrow("AUTHORIZATION_ATTESTATION_REQUIRED");
    await expect(admin.mutation(api.targets.register, { teamId, name: "x", origin: "http://127.0.0.1:3000", authorizedToTest: true })).rejects.toThrow();
  });
});

describe("approval, leases and evidence", () => {
  it("requires independent admin approval and prevents duplicate claims", async () => {
    const { dev, admin, outsider, teamId, reportId } = await setup();
    const runId = await dev.mutation(api.runs.request, { reportId, path: "/buggy", actions: steps });
    expect(await dev.mutation(api.runs.claimNext, { teamId })).toBeNull();
    await expect(dev.mutation(api.runs.approve, { runId })).rejects.toThrow("FORBIDDEN");
    await expect(outsider.query(api.runs.get, { runId })).rejects.toThrow("FORBIDDEN");
    await admin.mutation(api.runs.approve, { runId });
    await expect(admin.mutation(api.runs.approve, { runId })).rejects.toThrow("INVALID_STATE");
    expect((await dev.mutation(api.runs.claimNext, { teamId }))?._id).toBe(runId);
    expect(await dev.mutation(api.runs.claimNext, { teamId })).toBeNull();
    await expect(admin.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: true }] } })).rejects.toThrow("INVALID_LEASE");
    await expect(dev.mutation(api.runs.complete, { runId, result: { assertions: [] } })).rejects.toThrow();
    await dev.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
    expect((await dev.query(api.runs.get, { runId })).status).toBe("completed");
  });
  it("blocks self-approval even for an owner", async () => {
    const { owner, reportId } = await setup();
    const runId = await owner.mutation(api.runs.request, { reportId, path: "/buggy", actions: steps });
    await expect(owner.mutation(api.runs.approve, { runId })).rejects.toThrow("INDEPENDENT_APPROVAL_REQUIRED");
  });
  it("checks target revocation and approver demotion before claim", async () => {
    const { dev, admin, owner, reportId, targetId, teamId } = await setup();
    const runId = await dev.mutation(api.runs.request, { reportId, path: "/buggy", actions: steps });
    await admin.mutation(api.runs.approve, { runId });
    await admin.mutation(api.targets.setEnabled, { targetId, enabled: false });
    expect(await dev.mutation(api.runs.claimNext, { teamId })).toBeNull();
    await admin.mutation(api.targets.setEnabled, { targetId, enabled: true });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_admin", role: "viewer" });
    expect(await dev.mutation(api.runs.claimNext, { teamId })).toBeNull();
  });
  it("cannot complete with an expired lease or revoked membership", async () => {
    const { t, dev, owner, admin, reportId, teamId } = await setup();
    const runId = await dev.mutation(api.runs.request, { reportId, path: "/buggy", actions: steps });
    await admin.mutation(api.runs.approve, { runId });
    await dev.mutation(api.runs.claimNext, { teamId });
    await t.run(async (ctx) => { await ctx.db.patch("runs", runId, { leaseUntil: Date.now() - 1 }); });
    await expect(dev.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: true }] } })).rejects.toThrow("INVALID_LEASE");
    await admin.mutation(api.runs.expire, { runId });
    expect((await dev.query(api.runs.get, { runId })).failureCode).toBe("lease_expired");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_dev" });
    await expect(dev.query(api.runs.get, { runId })).rejects.toThrow("FORBIDDEN");
  });
  it("stores patch proposals as inert, independently reviewed artifacts", async () => {
    const { dev, admin, reportId, teamId, t } = await setup();
    const runId = await dev.mutation(api.runs.request, { reportId, path: "/buggy", actions: steps });
    const proposal = { runId, baseCommit: "a".repeat(40), summary: "Apply the discount once", diff: "- quantity * 20\n+ 20" };
    await expect(dev.mutation(api.proposals.create, proposal)).rejects.toThrow("EVIDENCE_REQUIRED");
    await admin.mutation(api.runs.approve, { runId });
    await dev.mutation(api.runs.claimNext, { teamId });
    await dev.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
    const proposalId = await dev.mutation(api.proposals.create, proposal);
    const expectedSnapshot = (await admin.query(api.proposals.inspect, { teamId, runId, proposalId })).snapshot!;
    await expect(dev.mutation(api.proposals.review, { teamId, runId, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot })).rejects.toThrow("FORBIDDEN");
    await admin.mutation(api.proposals.review, { teamId, runId, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot });
    expect((await dev.query(api.proposals.list, { teamId }))[0].status).toBe("accepted");
    const events = await t.run(async (ctx) => ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", teamId)).collect());
    expect(events.some((event) => event.kind === "proposal.accepted")).toBe(true);
    expect(events.some((event) => event.kind.includes("applied"))).toBe(false);
  });
});
