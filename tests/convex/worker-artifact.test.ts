/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import * as auth from "../../convex/lib/auth";
import { syntheticPng } from "../fixtures/evidence-png";

const modules = import.meta.glob("../../convex/**/*.ts");
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_artifactOwner" });
  const worker = t.withIdentity({ subject: "user_artifactWorker" });
  const reviewer = t.withIdentity({ subject: "user_artifactReviewer" });
  const viewer = t.withIdentity({ subject: "user_artifactViewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_artifactOutsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic artifact handoff" });
  for (const [subject, role] of [["user_artifactWorker", "developer"], ["user_artifactReviewer", "admin"], ["user_artifactViewer", "viewer"]] as const) await owner.mutation(api.teams.setMember, { teamId, subject, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await worker.mutation(api.reports.create, { teamId, targetId, title: "Synthetic capture", description: "Not live evidence" });
  const runId = await worker.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] });
  const pendingArgs = { teamId, runId, step: 0 };
  const args = { ...pendingArgs, png: syntheticPng({ ancillary: true }), authorizeQuarantine: true, acknowledgeAdminAccess: true };
  const complete = async () => {
    await reviewer.mutation(api.runs.approve, { runId });
    await worker.mutation(api.runs.claimNext, { teamId });
    await worker.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
  };
  return { t, owner, worker, reviewer, viewer, outsider, teamId, targetId, reportId, runId, args, pendingArgs, complete };
}
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("explicit receipt-backed artifact quarantine, local unsynced contract", () => {
  it("denies anonymous, viewer and outsider upload/status requests, including forged role claims", async () => {
    const h = await setup(); await h.complete();
    for (const [client, code] of [[h.t, "UNAUTHENTICATED"], [h.viewer, "FORBIDDEN"], [h.outsider, "FORBIDDEN"]] as const) {
      await expect(client.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow(code);
      await expect(client.query(api.evidence.artifactStatus, h.pendingArgs)).rejects.toThrow(code);
    }
  });
  it("requires both explicit acknowledgments and a completed, action-aligned run", async () => {
    const h = await setup();
    await expect(h.worker.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow("TERMINAL_RUN_REQUIRED");
    await h.complete();
    for (const flag of ["authorizeQuarantine", "acknowledgeAdminAccess"] as const) await expect(h.worker.mutation(api.evidence.uploadArtifact, { ...h.args, [flag]: false })).rejects.toThrow("EXPLICIT_UPLOAD_REQUIRED");
    for (const step of [-1, 0.5, 1, 12]) await expect(h.worker.mutation(api.evidence.uploadArtifact, { ...h.args, step })).rejects.toThrow("INVALID_ARTIFACT_CONTEXT");
    await h.t.run(async ctx => { await ctx.db.patch("runs", h.runId, { status: "failed", failureCode: "cleanup_failed", result: undefined }); });
    await expect(h.worker.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow("COMPLETED_RUN_REQUIRED");
  });
  it("denies foreign IDs, stale roles, membership loss and corrupt run context before storage", async () => {
    const h = await setup(); await h.complete();
    const otherTeam = await h.outsider.mutation(api.teams.create, { name: "Other synthetic team" });
    await expect(h.outsider.mutation(api.evidence.uploadArtifact, { ...h.args, teamId: otherTeam })).rejects.toThrow("NOT_FOUND");
    await h.owner.mutation(api.teams.setMember, { teamId: h.teamId, subject: "user_artifactWorker", role: "viewer" });
    await expect(h.worker.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow("FORBIDDEN");
    await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: "user_artifactWorker" });
    await expect(h.worker.query(api.evidence.artifactStatus, h.pendingArgs)).rejects.toThrow("FORBIDDEN");
    await h.t.run(async ctx => { await ctx.db.patch("reports", h.reportId, { teamId: otherTeam }); });
    await expect(h.owner.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow("INVALID_RUN_CONTEXT");
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it("stores one metadata-stripped manual quarantine and returns a bounded context receipt", async () => {
    const h = await setup(); await h.complete();
    const before = await h.owner.query(api.runs.get, { runId: h.runId });
    const status = await h.worker.mutation(api.evidence.uploadArtifact, h.args);
    expect(status).toMatchObject({ ...h.pendingArgs, state: "quarantined" });
    const bytes = await h.worker.mutation(api.evidence.read, { teamId: h.teamId, evidenceId: status.evidenceId });
    expect(new Uint8Array(bytes.png)).toEqual(new Uint8Array(syntheticPng()));
    expect(bytes.source).toBe("manual");
    expect((await h.viewer.query(api.evidence.list, { teamId: h.teamId, runId: h.runId })).entries).toEqual([]);
    expect(await h.owner.query(api.runs.get, { runId: h.runId })).toEqual(before);
    expect(JSON.stringify(status)).not.toMatch(/digest|storage|png|https?:|path/i);
  });
  it("deduplicates concurrent/equal requests and rejects conflicting bytes without extra audit/storage", async () => {
    const h = await setup(); await h.complete();
    const statuses = await Promise.all([h.worker.mutation(api.evidence.uploadArtifact, h.args), h.worker.mutation(api.evidence.uploadArtifact, h.args)]);
    expect(statuses[0]).toEqual(statuses[1]);
    await expect(h.worker.mutation(api.evidence.uploadArtifact, { ...h.args, png: syntheticPng({ pixel: [255, 0, 0] }) })).rejects.toThrow("ARTIFACT_CONFLICT");
    const evidence = await h.t.run(ctx => ctx.db.query("evidence").collect());
    expect(evidence).toHaveLength(1);
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(1);
    expect(await h.t.run(ctx => ctx.db.query("events").withIndex("by_team_entity_at", q => q.eq("teamId", h.teamId).eq("entityId", statuses[0].evidenceId)).collect())).toHaveLength(1);
  });
  it("reconciles metadata without pixels or mutation replay and does not let another developer discover quarantine", async () => {
    const h = await setup(); await h.complete();
    expect(await h.worker.query(api.evidence.artifactStatus, h.pendingArgs)).toBeNull();
    const status = await h.worker.mutation(api.evidence.uploadArtifact, h.args);
    expect(await h.worker.query(api.evidence.artifactStatus, h.pendingArgs)).toEqual(status);
    await h.owner.mutation(api.teams.setMember, { teamId: h.teamId, subject: "user_artifactPeer", role: "developer" });
    const peer = h.t.withIdentity({ subject: "user_artifactPeer" });
    expect(await peer.query(api.evidence.artifactStatus, h.pendingArgs)).toBeNull();
    await expect(peer.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow("ARTIFACT_CONFLICT");
    expect(await h.reviewer.query(api.evidence.artifactStatus, h.pendingArgs)).toEqual(status);
  });
  it("never reopens shared/deleted evidence or extends expiry, and drops the content fingerprint on deletion", async () => {
    const h = await setup(); await h.complete();
    const status = await h.worker.mutation(api.evidence.uploadArtifact, h.args);
    const before = await h.t.run(ctx => ctx.db.get("evidence", status.evidenceId));
    await h.reviewer.mutation(api.evidence.reviewAndShare, { teamId: h.teamId, evidenceId: status.evidenceId, redactedPng: syntheticPng({ pixel: [255, 255, 255] }), reviewedForSensitiveData: true, shareWithTeam: true });
    expect((await h.worker.mutation(api.evidence.uploadArtifact, h.args)).state).toBe("shared");
    expect((await h.t.run(ctx => ctx.db.get("evidence", status.evidenceId)))?.expiresAt).toBe(before?.expiresAt);
    await h.worker.mutation(api.evidence.remove, { teamId: h.teamId, evidenceId: status.evidenceId });
    expect((await h.worker.mutation(api.evidence.uploadArtifact, h.args)).state).toBe("deleted");
    const tombstone = await h.t.run(ctx => ctx.db.get("evidence", status.evidenceId));
    expect(tombstone?.artifactStep).toBe(0);
    expect(tombstone).not.toHaveProperty("artifactDigest");
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it("rolls back handoff identity, storage and audit together, and preserves existing lifetime limits", async () => {
    const h = await setup(); await h.complete();
    const spy = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    await expect(h.worker.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE"); spy.mockRestore();
    expect(await h.worker.query(api.evidence.artifactStatus, h.pendingArgs)).toBeNull();
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
    for (let i = 0; i < 20; i++) await h.worker.mutation(api.evidence.upload, { teamId: h.teamId, runId: h.runId, png: syntheticPng() });
    await expect(h.worker.mutation(api.evidence.uploadArtifact, h.args)).rejects.toThrow("EVIDENCE_LIMIT");
  });
});
