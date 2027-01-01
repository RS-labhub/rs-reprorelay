/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import { syntheticPng } from "../fixtures/evidence-png";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { ArtifactDeliveryClient } from "../../src/lib/factory/artifact-client";
import { ArtifactCapture, prepareWorkerArtifact, reconcileWorkerArtifact } from "../../src/lib/factory/worker-artifact";
import { decodeArtifactRequest } from "../../src/lib/domain/artifact-delivery";

const modules = import.meta.glob("../../convex/**/*.ts");
const secret = "s".repeat(43);
const hash = async (value: string | ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : value)), byte => byte.toString(16).padStart(2, "0")).join("");
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_deliveryOwner" });
  const worker = t.withIdentity({ subject: "user_deliveryWorker" });
  const viewer = t.withIdentity({ subject: "user_deliveryViewer", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic delivery" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_deliveryWorker", role: "developer" });
  await owner.mutation(api.teams.setMember, { teamId, subject: "user_deliveryViewer", role: "viewer" });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic app", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  const reportId = await worker.mutation(api.reports.create, { teamId, targetId, title: "Synthetic menu", description: "Synthetic evidence only" });
  const runId = await worker.mutation(api.runs.request, { reportId, path: "/", actions: [{ kind: "assert_text", selector: '[data-testid="menu"]', expected: "Open" }] });
  await owner.mutation(api.runs.approve, { runId });
  await worker.mutation(api.runs.claimNext, { teamId });
  await worker.mutation(api.runs.complete, { runId, result: { assertions: [{ step: 0, passed: false }] } });
  const png = syntheticPng();
  const request = { teamId, runId, step: 0, digest: await hash(png), requestHash: await hash(secret), purpose: "upload" as "upload" | "reconcile" };
  const approve = (client = worker, input = request) => client.mutation(api.artifactDelivery.authorize, { ...input, authorizeQuarantine: true, acknowledgeAdminAccess: true });
  const send = (path: string, body?: ArrayBuffer, token = secret) => t.fetch(`/worker-artifacts/${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": body ? "image/png" : "application/json" }, body: body ?? "{}" });
  return { t, owner, worker, viewer, teamId, runId, reportId, request, png, approve, send };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("SaaS artifact delivery grants", () => {
  it("denies anonymous, forged-role viewer and foreign-team grant inspection/authorization", async () => {
    const h = await setup();
    const outsider = h.t.withIdentity({ subject: "user_deliveryOutside", role: "owner" });
    for (const client of [h.t, h.viewer, outsider]) {
      await expect(client.query(api.artifactDelivery.inspect, h.request)).rejects.toThrow();
      await expect(h.approve(client)).rejects.toThrow();
    }
    const other = await outsider.mutation(api.teams.create, { name: "Other synthetic team" });
    await expect(h.approve(outsider, { ...h.request, teamId: other })).rejects.toThrow("NOT_FOUND");
  });
  it("requires both quarantine acknowledgments and coherent completed-run context", async () => {
    const h = await setup();
    for (const flag of ["authorizeQuarantine", "acknowledgeAdminAccess"] as const) await expect(h.worker.mutation(api.artifactDelivery.authorize, { ...h.request, authorizeQuarantine: true, acknowledgeAdminAccess: true, [flag]: false })).rejects.toThrow();
    await expect(h.approve(h.worker, { ...h.request, step: 1 })).rejects.toThrow();
    await h.t.run(ctx => ctx.db.patch("runs", h.runId, { status: "failed", result: undefined, failureCode: "cleanup_failed" }));
    await expect(h.approve()).rejects.toThrow("COMPLETED_RUN_REQUIRED");
  });
  it("rejects missing/unknown credentials before accepting pixels and sanitizes all errors", async () => {
    const h = await setup();
    for (const token of ["", "malformed", "x".repeat(43), secret]) {
      const response = await h.send("upload", h.png, token);
      expect(response.status).toBe(401);
      expect(await response.text()).toBe('{"error":"ARTIFACT_ACCESS_DENIED"}');
    }
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it("denies changed membership, removal/rejoin, closed team, revocation and expired grants", async () => {
    const h = await setup(); await h.approve();
    await h.owner.mutation(api.teams.setMember, { teamId: h.teamId, subject: "user_deliveryWorker", role: "viewer" });
    expect((await h.send("upload", h.png)).status).toBe(401);
    await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: "user_deliveryWorker" });
    await h.owner.mutation(api.teams.setMember, { teamId: h.teamId, subject: "user_deliveryWorker", role: "developer" });
    expect((await h.send("context")).status).toBe(401);
    const next = { ...h.request, requestHash: await hash("n".repeat(43)) };
    await h.approve(h.worker, next);
    await h.worker.mutation(api.artifactDelivery.revoke, { teamId: h.teamId, requestHash: next.requestHash });
    expect((await h.send("status", undefined, "n".repeat(43))).status).toBe(401);
    const expirySecret = "e".repeat(43);
    const grant = await h.approve(h.worker, { ...h.request, requestHash: await hash(expirySecret) });
    if (grant.expiresAt === null) throw new Error("SYNTHETIC_APPROVED_GRANT_MISSING_EXPIRY");
    expect((await h.send("status", undefined, expirySecret)).status).toBe(200);
    vi.useFakeTimers(); vi.setSystemTime(grant.expiresAt + 1);
    expect((await h.send("status", undefined, expirySecret)).status).toBe(401);
  });
  it("binds the exact sanitized bytes, step and grant purpose without any client actor or team override", async () => {
    const h = await setup(); await h.approve();
    expect((await h.send("upload", syntheticPng({ pixel: [255, 0, 0] }))).status).toBe(409);
    expect((await h.send("upload?teamId=other", h.png)).status).toBe(400);
    expect((await h.send("upload", new ArrayBuffer(512 * 1024 + 1))).status).toBe(400);
    const readSecret = "r".repeat(43);
    await h.approve(h.worker, { ...h.request, requestHash: await hash(readSecret), purpose: "reconcile" });
    expect((await h.send("upload", h.png, readSecret)).status).toBe(401);
    expect((await h.send("context", undefined, readSecret)).status).toBe(401);
    expect(await (await h.send("status", undefined, readSecret)).json()).toBeNull();
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
  it("delivers one quarantine, consumes the grant atomically and reconciles a lost response without replay", async () => {
    const h = await setup(); await h.approve();
    const context = await (await h.send("context")).json();
    expect(context).toMatchObject({ teamId: h.teamId, runId: h.runId, step: 0, digest: h.request.digest });
    const delivered = await (await h.send("upload", h.png)).json();
    expect(delivered).toMatchObject({ teamId: h.teamId, runId: h.runId, step: 0, state: "quarantined" });
    expect((await h.send("upload", h.png)).status).toBe(409);
    expect(await (await h.send("status")).json()).toEqual(delivered);
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(1);
    expect((await h.viewer.query(api.evidence.list, { teamId: h.teamId, runId: h.runId })).entries).toEqual([]);
    await expect(h.worker.mutation(api.evidence.reviewAndShare, { teamId: h.teamId, evidenceId: delivered.evidenceId, redactedPng: h.png, reviewedForSensitiveData: true, shareWithTeam: true })).rejects.toThrow();
    const grants = await h.t.run(ctx => ctx.db.query("artifactGrants").collect());
    expect(JSON.stringify(grants)).not.toContain(secret);
    expect(grants[0].usedAt).toBeTypeOf("number");
  });
  it("does not extend grants or transfer their actor through repeated approval", async () => {
    const h = await setup();
    const first = await h.approve();
    expect(await h.approve()).toEqual(first);
    await expect(h.approve(h.owner)).rejects.toThrow("ARTIFACT_GRANT_CONFLICT");
    await expect(h.owner.mutation(api.artifactDelivery.revoke, { teamId: h.teamId, requestHash: h.request.requestHash })).rejects.toThrow("FORBIDDEN");
    await expect(h.approve(h.worker, { ...h.request, digest: "a".repeat(64) })).rejects.toThrow("ARTIFACT_GRANT_CONFLICT");
  });
  it("keeps status metadata-only after sharing/deletion and requires fresh read-only grants for restart recovery", async () => {
    const h = await setup(); await h.approve();
    const delivered = await (await h.send("upload", h.png)).json();
    await h.owner.mutation(api.evidence.reviewAndShare, { teamId: h.teamId, evidenceId: delivered.evidenceId, redactedPng: h.png, reviewedForSensitiveData: true, shareWithTeam: true });
    const readSecret = "r".repeat(43);
    await h.approve(h.worker, { ...h.request, requestHash: await hash(readSecret), purpose: "reconcile" });
    expect(await (await h.send("status", undefined, readSecret)).json()).toEqual({ ...delivered, state: "shared" });
    await h.worker.mutation(api.evidence.remove, { teamId: h.teamId, evidenceId: delivered.evidenceId });
    const status = await (await h.send("status", undefined, readSecret)).json();
    expect(status).toEqual({ ...delivered, state: "deleted" });
    expect(JSON.stringify(status)).not.toMatch(/png|digest|storage|https?:/i);
  });
  it("serializes concurrent deliveries and rolls back storage, evidence and grant use on audit failure", async () => {
    const h = await setup(); await h.approve();
    const auth = await import("../../convex/lib/auth");
    const audit = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    expect((await h.send("upload", h.png)).status).toBe(503);
    audit.mockRestore();
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toEqual([]);
    expect((await h.t.run(ctx => ctx.db.query("artifactGrants").collect()))[0].usedAt).toBeUndefined();
    // Competing server requests exercise atomic consumption, not a client retry policy.
    const responses = await Promise.all([h.send("upload", h.png), h.send("upload", h.png)]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(1);
    expect(await h.t.run(ctx => ctx.db.query("evidence").collect())).toHaveLength(1);
  });
  it("denies team closure or corrupt context on every use and bounds lifetime grants", async () => {
    const h = await setup(); await h.approve();
    await h.t.run(ctx => ctx.db.patch("teams", h.teamId, { deletion: { by: "user_deliveryOwner", at: Date.now() } }));
    expect((await h.send("upload", h.png)).status).toBe(401);
    const outsider = h.t.withIdentity({ subject: "user_contextOutside" });
    const other = await outsider.mutation(api.teams.create, { name: "Other synthetic context" });
    await h.t.run(async ctx => {
      await ctx.db.patch("teams", h.teamId, { deletion: undefined });
      await ctx.db.patch("reports", h.reportId, { teamId: other });
    });
    expect((await h.send("context")).status).toBe(409);
    await h.t.run(ctx => ctx.db.patch("reports", h.reportId, { teamId: h.teamId }));
    for (let i = 1; i < 40; i++) await h.approve(h.worker, { ...h.request, requestHash: await hash(`synthetic-${i}`) });
    await expect(h.approve(h.worker, { ...h.request, requestHash: await hash("one-too-many") })).rejects.toThrow("ARTIFACT_GRANT_LIMIT");
  });
  it("reconciles a committed-but-lost real HTTP handoff through the receipt core without a second upload", async () => {
    const h = await setup();
    const root = await mkdtemp(join(resolve("artifacts"), "artifact-http-contract-"));
    let uploadAttempts = 0;
    try {
      const client = new ArtifactDeliveryClient("https://app.example", "https://synthetic.convex.site", { teamId: h.teamId, runId: h.runId, step: 0, digest: h.request.digest, purpose: "upload" }, async (url, init) => {
        const path = new URL(String(url)).pathname;
        const response = await h.t.fetch(path, init);
        if (path.endsWith("/upload")) {
          uploadAttempts++;
          if (response.ok) throw new Error("SYNTHETIC_COMMITTED_RESPONSE_LOST");
        }
        return response;
      });
      const descriptor = decodeArtifactRequest(new URL(client.approval().url).searchParams.get("request")!);
      await h.approve(h.worker, { ...h.request, requestHash: descriptor.requestHash });
      const context = await client.context();
      const capture = await ArtifactCapture.create(root, h.runId, context.plan);
      await capture.record(0, h.png);
      const artifact = await prepareWorkerArtifact(root, h.runId, context.plan, context.result, 0);
      const selection = { ...artifact.selection(h.teamId), authorizeQuarantine: true, acknowledgeAdminAccess: true };
      await expect(artifact.submit(selection, client)).rejects.toThrow("RECONCILE_REQUIRED");
      await expect(artifact.submit(selection, client)).rejects.toThrow("RECONCILE_REQUIRED");
      await rm(join(root, h.runId, "assertion-0.png"));
      const confirmed = await reconcileWorkerArtifact(root, h.runId, 0, h.teamId, client);
      expect(confirmed).toMatchObject({ teamId: h.teamId, runId: h.runId, step: 0, state: "quarantined" });
      expect(uploadAttempts).toBe(1);
      expect(await h.t.run(ctx => ctx.db.system.query("_storage").collect())).toHaveLength(1);
      expect(await h.t.run(ctx => ctx.db.query("evidence").collect())).toHaveLength(1);
      expect(await h.t.run(ctx => ctx.db.query("events").withIndex("by_team_kind_at", q => q.eq("teamId", h.teamId).eq("kind", "evidence.uploaded")).collect())).toHaveLength(1);
    } finally {
      if (dirname(root) !== resolve("artifacts")) throw new Error("UNEXPECTED_SYNTHETIC_CLEANUP_PATH");
      await rm(root, { recursive: true, force: true });
    }
  }, 30000);
  it("does not expose internal capability mutations as public functions", async () => {
    const h = await setup();
    // Internal functions require the server-side verifier hash, never a client identity claim.
    await expect(h.t.mutation(internal.artifactDelivery.deliver, { requestHash: "a".repeat(64), png: h.png })).rejects.toThrow("ARTIFACT_ACCESS_DENIED");
  });
});
