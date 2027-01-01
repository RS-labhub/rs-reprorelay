import { mkdtemp, readFile, writeFile, mkdir, link, symlink, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArtifactCapture, createWorkerCapture, describeWorkerArtifact, describeWorkerSubmission, prepareWorkerArtifact, reconcileWorkerArtifact } from "../../src/lib/factory/worker-artifact";
import { syntheticPng } from "../fixtures/evidence-png";
import { REPORT_BUDGET_MS } from "../../src/lib/domain/worker";

const plan = { version: 1 as const, origin: "https://fixture.reprorelay.dev", path: "/", actions: [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }] };
const result = { assertions: [{ step: 0, passed: false }] };
const roots: string[] = [];
const active = new Set<Promise<void>>();
// These exercise real, synced filesystem operations, not a five-second product deadline.
// Let timed-out bodies settle before cleanup so teardown cannot race their outstanding writes.
function fileTest(name: string, body: () => Promise<void>): void {
  it(name, async () => {
    const work = body(); active.add(work);
    try { await work; } finally { active.delete(work); }
  }, 30_000);
}
async function fixture() {
  const fixtureRoot = resolve("artifacts", "worker-artifact-tests");
  await mkdir(fixtureRoot, { recursive: true, mode: 0o700 });
  const root = await mkdtemp(join(fixtureRoot, "capture-"));
  roots.push(root);
  const capture = await ArtifactCapture.create(root, "runfixture", plan);
  await capture.record(0, syntheticPng({ ancillary: true }));
  return { root, capture, prepare: () => prepareWorkerArtifact(root, "runfixture", plan, result, 0) };
}
afterEach(async () => {
  await Promise.allSettled([...active]);
  vi.restoreAllMocks(); vi.useRealTimers();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
}, 60_000);

describe("receipt-bound, explicit worker artifact handoff", () => {
  fileTest("reserves a fresh directory and refuses pre-existing directories and traversal", async () => {
    const { root } = await fixture();
    await expect(createWorkerCapture(join(root, "arbitraryoutput"), plan)).rejects.toThrow("INVALID_ARTIFACT");
    await expect(ArtifactCapture.create(root, "runfixture", plan)).rejects.toThrow("INVALID_ARTIFACT");
    for (const runId of ["../other", "C:\\private", "run:stream", "CON", "run.", "run/other"]) {
      await expect(ArtifactCapture.create(root, runId, plan)).rejects.toThrow("INVALID_ARTIFACT");
    }
  });
  fileTest("records only approved assertions and never overwrites", async () => {
    const { capture, root } = await fixture();
    await expect(capture.record(0, syntheticPng())).rejects.toThrow("INVALID_ARTIFACT");
    await expect(capture.record(1, syntheticPng())).rejects.toThrow("INVALID_ARTIFACT");
    expect(await readFile(join(root, "runfixture", "assertion-0.png"))).toEqual(Buffer.from(syntheticPng({ ancillary: true })));
  });
  fileTest("rejects oversized capture bytes before writing a screenshot or receipt", async () => {
    const { root } = await fixture();
    const capture = await ArtifactCapture.create(root, "oversizedrun", plan);
    await expect(capture.record(0, new ArrayBuffer(512 * 1024 + 1))).rejects.toThrow("INVALID_ARTIFACT");
    await expect(readFile(join(root, "oversizedrun", "assertion-0.png"))).rejects.toThrow();
  });
  fileTest("requires matching plan, ordered terminal observations, and a receipt for the selected file", async () => {
    const { root, prepare } = await fixture();
    await expect(prepareWorkerArtifact(root, "runfixture", { ...plan, path: "/changed" }, result, 0)).rejects.toThrow("INVALID_ARTIFACT");
    await expect(prepareWorkerArtifact(root, "runfixture", plan, { assertions: [] }, 0)).rejects.toThrow("INVALID_ARTIFACT");
    await writeFile(join(root, "runfixture", "assertion-1.png"), Buffer.from(syntheticPng()));
    await expect(prepareWorkerArtifact(root, "runfixture", plan, result, 1)).rejects.toThrow("INVALID_ARTIFACT");
    expect((await prepare()).selection("teamfixture")).toMatchObject({ teamId: "teamfixture", runId: "runfixture", step: 0 });
  });
  fileTest("rejects replaced files, hard links and oversized reads without ingesting unrelated files", async () => {
    const { root, prepare } = await fixture();
    const path = join(root, "runfixture", "assertion-0.png");
    await writeFile(path, Buffer.from(syntheticPng({ pixel: [255, 0, 0] })));
    await expect(prepare()).rejects.toThrow("INVALID_ARTIFACT");
    await writeFile(path, Buffer.from(syntheticPng({ ancillary: true })));
    await link(path, join(root, "unrelated.png"));
    await expect(prepare()).rejects.toThrow("INVALID_ARTIFACT");
  });
  fileTest("refuses a junction in the selected run path", async () => {
    const { root } = await fixture();
    const other = join(root, "other"); await mkdir(other);
    await symlink(other, join(root, "linkedrun"), "junction");
    await expect(prepareWorkerArtifact(root, "linkedrun", plan, result, 0)).rejects.toThrow("INVALID_ARTIFACT");
  });
  fileTest("freezes prepared metadata-stripped bytes and requires exact quarantine approval before any operation", async () => {
    const { root, prepare } = await fixture();
    const artifact = await prepare();
    const upload = vi.fn();
    const selection = artifact.selection("teamfixture");
    expect(JSON.stringify(artifact)).toBe("{}");
    await expect(artifact.submit({ ...selection, acknowledgeAdminAccess: false }, { upload })).rejects.toThrow("EXPLICIT_APPROVAL_REQUIRED");
    expect(upload).not.toHaveBeenCalled();
    await writeFile(join(root, "runfixture", "assertion-0.png"), Buffer.from(syntheticPng({ pixel: [255, 0, 0] })));
    upload.mockResolvedValue({ teamId: "teamfixture", runId: "runfixture", step: 0, evidenceId: "evidencefixture", state: "quarantined" });
    await artifact.submit({ ...selection, authorizeQuarantine: true, acknowledgeAdminAccess: true }, { upload });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(upload.mock.calls[0][0].png)).toEqual(new Uint8Array(syntheticPng()));
    expect(await readFile(join(root, "runfixture", "assertion-0.png"))).toEqual(Buffer.from(syntheticPng({ pixel: [255, 0, 0] })));
  });
  fileTest("journals before sending, blocks duplicate/restarted submissions and reconciles explicitly without replay", async () => {
    const { root, prepare } = await fixture();
    const artifact = await prepare();
    const approval = { ...artifact.selection("teamfixture"), authorizeQuarantine: true, acknowledgeAdminAccess: true };
    const upload = vi.fn().mockRejectedValue(new Error("lost response"));
    expect(await describeWorkerArtifact(root, "runfixture", 0)).toEqual({ digest: artifact.selection("teamfixture").digest });
    await expect(artifact.submit(approval, { upload })).rejects.toThrow("RECONCILE_REQUIRED");
    await expect(describeWorkerArtifact(root, "runfixture", 0)).rejects.toThrow("RECONCILE_REQUIRED");
    expect(await describeWorkerSubmission(root, "runfixture", 0, "teamfixture")).toEqual({ digest: artifact.selection("teamfixture").digest });
    await expect((await prepare()).submit(approval, { upload })).rejects.toThrow("RECONCILE_REQUIRED");
    expect(upload).toHaveBeenCalledTimes(1);
    const lookup = vi.fn().mockResolvedValue(null);
    expect(await artifact.reconcile("teamfixture", { lookup })).toBeNull();
    await expect(artifact.submit(approval, { upload })).rejects.toThrow("RECONCILE_REQUIRED");
    lookup.mockResolvedValue({ teamId: "teamfixture", runId: "runfixture", step: 0, evidenceId: "evidencefixture", state: "quarantined" });
    expect((await artifact.reconcile("teamfixture", { lookup }))?.evidenceId).toBe("evidencefixture");
    expect(upload).toHaveBeenCalledTimes(1);
    expect(await readFile(join(root, "runfixture", "assertion-0.png"))).toEqual(Buffer.from(syntheticPng({ ancillary: true })));
  });
  fileTest("prevents concurrent submissions and ignores mismatched responses without trusting arbitrary error text", async () => {
    const { prepare } = await fixture();
    const artifact = await prepare();
    const approval = { ...artifact.selection("teamfixture"), authorizeQuarantine: true, acknowledgeAdminAccess: true };
    const upload = vi.fn().mockResolvedValue({ teamId: "wrongteam", runId: "runfixture", step: 0, evidenceId: "evidencefixture", state: "quarantined" });
    const outcomes = await Promise.allSettled([artifact.submit(approval, { upload }), artifact.submit(approval, { upload })]);
    expect(outcomes.every(outcome => outcome.status === "rejected" && outcome.reason.message === "RECONCILE_REQUIRED")).toBe(true);
    expect(upload).toHaveBeenCalledTimes(1);
  });
  fileTest("does not send when the journal cannot be durably created", async () => {
    const { root, prepare } = await fixture();
    const artifact = await prepare();
    await mkdir(join(root, "runfixture", "assertion-0.submitted.json"));
    const upload = vi.fn();
    await expect(artifact.submit({ ...artifact.selection("teamfixture"), authorizeQuarantine: true, acknowledgeAdminAccess: true }, { upload })).rejects.toThrow("RECONCILE_REQUIRED");
    expect(upload).not.toHaveBeenCalled();
  });
  fileTest("can reconcile after local image loss without reading pixels, guessing success or uploading again", async () => {
    const { root, prepare } = await fixture();
    const artifact = await prepare();
    const upload = vi.fn().mockRejectedValue(new Error("lost response"));
    await expect(artifact.submit({ ...artifact.selection("teamfixture"), authorizeQuarantine: true, acknowledgeAdminAccess: true }, { upload })).rejects.toThrow("RECONCILE_REQUIRED");
    await rm(join(root, "runfixture", "assertion-0.png"));
    const status = { teamId: "teamfixture", runId: "runfixture", step: 0, evidenceId: "evidencefixture", state: "deleted" };
    const lookup = vi.fn().mockResolvedValue(status);
    expect(await reconcileWorkerArtifact(root, "runfixture", 0, "teamfixture", { lookup })).toEqual(status);
    await expect(reconcileWorkerArtifact(root, "runfixture", 0, "otherteam", { lookup })).rejects.toThrow("RECONCILE_REQUIRED");
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(1);
  });
  fileTest("bounds stalled upload and ignores a late response without confirming or replaying it", async () => {
    const { root, prepare } = await fixture();
    const artifact = await prepare();
    let settle!: (value: unknown) => void;
    let begin!: () => void;
    const started = new Promise<void>(resolve => { begin = resolve; });
    const upload = vi.fn(() => { begin(); return new Promise<unknown>(resolve => { settle = resolve; }); });
    vi.useFakeTimers();
    const rejected = expect(artifact.submit({ ...artifact.selection("teamfixture"), authorizeQuarantine: true, acknowledgeAdminAccess: true }, { upload })).rejects.toThrow("RECONCILE_REQUIRED");
    await started;
    await vi.advanceTimersByTimeAsync(REPORT_BUDGET_MS + 1);
    await rejected;
    settle({ teamId: "teamfixture", runId: "runfixture", step: 0, evidenceId: "evidencefixture", state: "quarantined" });
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenCalledTimes(1);
    await expect(readFile(join(root, "runfixture", "assertion-0.confirmed.json"))).rejects.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
});
