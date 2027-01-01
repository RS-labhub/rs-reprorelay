/// <reference types="vite/client" />
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { convexTest } from "convex-test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Browser } from "playwright";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { installSyntheticExecutionPrice } from "../fixtures/execution-price";

installSyntheticExecutionPrice();
import type { ReproductionPlan } from "../../src/lib/domain/plan";
import { executeInContext } from "../../src/lib/factory/browser-runner";
import { executeWorkerOnce, type WorkerOperations } from "../../src/lib/factory/worker-once";
import { WorkerBroker, type WorkerBackend } from "../../src/lib/factory/worker-broker";
import { dispatchApprovedRuns } from "../../src/lib/factory/worker-dispatch";
import { handleSessionRecovery } from "../../src/lib/factory/session-recovery";
import { ArtifactCapture, prepareWorkerArtifact } from "../../src/lib/factory/worker-artifact";
import { mastra } from "../../src/mastra";

const modules = import.meta.glob("../../convex/**/*.ts");
const localOrigin = "http://127.0.0.1:3100";
const storedOrigin = "https://fixture.reprorelay.dev";
const artifactRoot = resolve("artifacts/local-pipeline");
const actions: ReproductionPlan["actions"] = [
  { kind: "click", selector: '[data-testid="add-ticket"]' },
  { kind: "click", selector: '[data-testid="add-ticket"]' },
  { kind: "click", selector: '[data-testid="apply-discount"]' },
  { kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" },
];

let server: ChildProcess | undefined;
let browser: Browser | undefined;
const nodeFetch = vi.fn(() => Promise.reject(new Error("LOCAL_PIPELINE_NETWORK_FORBIDDEN")));
const browserRequests: string[] = [];

async function startFixture(): Promise<void> {
  // Own exactly this child. An occupied port fails rather than reusing/stopping an unknown server.
  server = spawn(process.execPath, [resolve("scripts/fixture-server.mjs")], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const child = server;
  await new Promise<void>((resolveReady, reject) => {
    const timer = setTimeout(() => finish(new Error("LOCAL_PIPELINE_FIXTURE_START_TIMEOUT")), 10_000);
    function finish(error?: Error) {
      clearTimeout(timer);
      child.stdout?.off("data", ready);
      child.off("exit", exited);
      child.off("error", failed);
      if (error) reject(error); else resolveReady();
    }
    function ready(data: Buffer) { if (data.toString().includes(`Synthetic fixture: ${localOrigin} (loopback only)`)) finish(); }
    function exited() { finish(new Error("LOCAL_PIPELINE_FIXTURE_UNAVAILABLE_CHECK_PORT_3100")); }
    function failed() { finish(new Error("LOCAL_PIPELINE_FIXTURE_START_FAILED")); }
    child.stdout?.on("data", ready);
    child.once("exit", exited);
    child.once("error", failed);
  });
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_pipelineOwner" });
  const reviewer = t.withIdentity({ subject: "user_pipelineReviewer" });
  const requester = t.withIdentity({ subject: "user_pipelineRequester" });
  const worker = t.withIdentity({ subject: "user_pipelineWorker" });
  const viewer = t.withIdentity({ subject: "user_pipelineViewer", role: "owner" });
  const outsider = t.withIdentity({ subject: "user_pipelineOutsider", role: "owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Synthetic local pipeline, not live collaboration" });
  for (const [subject, role] of [["user_pipelineReviewer", "admin"], ["user_pipelineRequester", "developer"], ["user_pipelineWorker", "developer"], ["user_pipelineViewer", "viewer"]] as const) await owner.mutation(api.teams.setMember, { teamId, subject, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic metadata only, executed with explicit loopback test adapter", origin: storedOrigin, authorizedToTest: true });
  const reportId = await owner.mutation(api.reports.create, { teamId, targetId, title: "Synthetic duplicate-discount regression", description: "Two local synthetic tickets receive one $20 discount. No payment, real target or live backend." });
  const runId = await owner.mutation(api.runs.request, { reportId, path: "/buggy", actions });
  return { t, owner, reviewer, requester, worker, viewer, outsider, teamId, targetId, reportId, runId };
}
type Harness = Awaited<ReturnType<typeof setup>>;

function execution(harness: Harness, stage: string, options: { loseClaim?: boolean; loseCompletion?: "before_commit" | "after_commit"; loseFailure?: "before_commit" | "after_commit" } = {}) {
  let claimed: Id<"runs"> | undefined;
  const calls = { claim: 0, validate: 0, execute: 0, complete: 0, fail: 0, contextsClosed: 0 };
  let captureRoot = "";
  let outputDir = "";
  let browserError: unknown;
  const operations: WorkerOperations = {
    claim: async () => {
      calls.claim++;
      const run = await harness.worker.mutation(api.runs.claimNext, { teamId: harness.teamId });
      if (!run) return null;
      claimed = run._id;
      if (options.loseClaim) throw new Error("SYNTHETIC_CLAIM_RESPONSE_LOST_AFTER_COMMIT");
      return { id: run._id, plan: run.plan, leaseUntil: run.leaseUntil };
    },
    complete: async (result) => {
      if (!claimed) throw new Error("LOCAL_PIPELINE_NOT_CLAIMED");
      calls.complete++;
      if (options.loseCompletion === "before_commit") throw new Error("SYNTHETIC_COMPLETION_LOST_BEFORE_COMMIT");
      await harness.worker.mutation(api.runs.complete, { runId: claimed, result });
      if (options.loseCompletion === "after_commit") throw new Error("SYNTHETIC_COMPLETION_RESPONSE_LOST_AFTER_COMMIT");
    },
    fail: async (failureCode) => {
      if (!claimed) throw new Error("LOCAL_PIPELINE_NOT_CLAIMED");
      calls.fail++;
      if (options.loseFailure === "before_commit") throw new Error("SYNTHETIC_FAILURE_LOST_BEFORE_COMMIT");
      await harness.worker.mutation(api.runs.fail, { runId: claimed, failureCode });
      if (options.loseFailure === "after_commit") throw new Error("SYNTHETIC_FAILURE_RESPONSE_LOST_AFTER_COMMIT");
    },
  };
  return {
    calls, get outputDir() { return outputDir; }, get captureRoot() { return captureRoot; }, get browserError() { return browserError; },
    run: () => executeWorkerOnce(operations, async (plan) => {
      calls.validate++;
      const workflow = await mastra.getWorkflow("reproductionWorkflow").createRun();
      const validated = await workflow.start({ inputData: plan });
      if (validated.status !== "success") throw new Error("LOCAL_PIPELINE_PREFLIGHT_FAILED");
      expect(validated.steps["validate-approved-plan"].status).toBe("success");
      expect(validated.result).toEqual(plan);
      return validated.result;
    }, async (plan, _workerOutputDir, signal) => {
      calls.execute++;
      if (!browser) throw new Error("LOCAL_PIPELINE_BROWSER_NOT_STARTED");
      if (!claimed) throw new Error("LOCAL_PIPELINE_NOT_CLAIMED");
      captureRoot = await mkdtemp(resolve(artifactRoot, `${stage}-`));
      const capture = await ArtifactCapture.create(captureRoot, claimed, plan);
      outputDir = resolve(captureRoot, claimed);
      const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
      context.on("request", (request) => browserRequests.push(request.url()));
      const abort = () => { void context.close().catch(() => {}); };
      signal.addEventListener("abort", abort, { once: true });
      try {
        if (signal.aborted) throw new Error("LOCAL_PIPELINE_ABORTED");
        // Test-only destination mapping. Never loosen publicOrigin or the production worker.
        expect(plan.origin).toBe(storedOrigin);
        return await executeInContext(context, { ...plan, origin: localOrigin }, outputDir, "local-fixture", capture);
      } catch (error) {
        browserError = error;
        throw error;
      } finally {
        signal.removeEventListener("abort", abort);
        await context.close();
        calls.contextsClosed++;
      }
    }, AbortSignal.timeout(15_000)),
  };
}

async function originalMismatch(harness: Harness, stage: string) {
  await harness.reviewer.mutation(api.runs.approve, { runId: harness.runId });
  const attempt = execution(harness, stage);
  expect(await attempt.run()).toBe("completed");
  expect(attempt.calls).toEqual({ claim: 1, validate: 1, execute: 1, complete: 1, fail: 0, contextsClosed: 1 });
  expect((await harness.owner.query(api.runs.get, { runId: harness.runId })).result?.assertions).toEqual([{ step: 3, passed: false }]);
  return attempt;
}

async function requestVerification(harness: Harness, fixedPath: string) {
  const data = await harness.owner.query(api.verification.context, { teamId: harness.teamId, runId: harness.runId });
  expect(data.canRequest).toBe(true);
  return harness.owner.mutation(api.verification.request, { teamId: harness.teamId, sourceRunId: harness.runId, fixedPath, reviewedAsNewRun: true, expectedSource: data.source! });
}

beforeAll(async () => {
  // This suite never loads env files or calls real WorkOS, Convex, model or Anchor clients.
  // Mastra runs only the existing deterministic in-memory plan-validation workflow.
  vi.stubEnv("REPRORELAY_ENABLE_ANCHOR", "false");
  vi.stubEnv("REPRORELAY_ENABLE_WORKER_BROKER", "false");
  vi.stubGlobal("fetch", nodeFetch);
  await mkdir(artifactRoot, { recursive: true });
  // Remove only this suite's generated summary so a failed rerun cannot leave it looking current.
  await rm(resolve(artifactRoot, "summary.json"), { force: true });
  await startFixture();
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.REPRORELAY_BROWSER_CHANNEL === "chrome" ? { channel: "chrome" } : {}), timeout: 10_000 });
  } catch { throw new Error("LOCAL_PIPELINE_BROWSER_UNAVAILABLE_USE_INSTALLED_CHROME_OR_INSTALL_CHROMIUM_SEPARATELY"); }
});
afterAll(async () => {
  try { await browser?.close(); }
  finally {
    const child = server;
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
  expect(nodeFetch).not.toHaveBeenCalled();
  expect(browserRequests.length).toBeGreaterThan(0);
  expect(browserRequests.every((url) => new URL(url).origin === localOrigin)).toBe(true);
});

describe("no-spend local browser plus mocked Convex pipeline", () => {
  it("denies unapproved, self-approved, viewer and outsider attempts before any browser execution", async () => {
    const h = await setup(), attempt = execution(h, "denied");
    expect(await attempt.run()).toBe("empty");
    expect(attempt.calls.execute).toBe(0);
    await expect(h.owner.mutation(api.runs.approve, { runId: h.runId })).rejects.toThrow("INDEPENDENT_APPROVAL_REQUIRED");
    await expect(h.viewer.mutation(api.runs.claimNext, { teamId: h.teamId })).rejects.toThrow("FORBIDDEN");
    await expect(h.outsider.query(api.runs.get, { runId: h.runId })).rejects.toThrow("FORBIDDEN");
    await expect(h.t.query(api.runs.get, { runId: h.runId })).rejects.toThrow("UNAUTHENTICATED");
    for (const [client, error] of [[h.t, "UNAUTHENTICATED"], [h.outsider, "FORBIDDEN"], [h.viewer, "FORBIDDEN"], [h.owner, "INVALID_LEASE"], [h.worker, "INVALID_LEASE"]] as const) {
      await expect(client.mutation(api.runs.fail, { runId: h.runId, failureCode: "execution_failed" })).rejects.toThrow(error);
    }
    expect((await h.owner.query(api.notifications.list, { teamId: h.teamId })).entries).toEqual([]);
    expect((await h.reviewer.query(api.notifications.list, { teamId: h.teamId })).entries).toEqual([]);
    expect((await h.owner.query(api.runs.inspect, { teamId: h.teamId, runId: h.runId })).events.map(event => event.kind)).toEqual(["run.requested"]);
    expect((await h.owner.query(api.runs.get, { runId: h.runId })).status).toBe("awaiting_approval");
  });

  it("carries real local mismatch, quarantined screenshot, inert review and fixed-path pass through public contracts", async () => {
    const h = await setup();
    const original = await originalMismatch(h, "original");
    const originalRun = await h.owner.query(api.runs.get, { runId: h.runId });
    const artifact = await prepareWorkerArtifact(original.captureRoot, h.runId, originalRun.plan, originalRun.result!, 3);
    let handoffAttempts = 0;
    await expect(artifact.submit({ ...artifact.selection(h.teamId), authorizeQuarantine: true, acknowledgeAdminAccess: true }, {
      upload: async input => {
        handoffAttempts++;
        await h.owner.mutation(api.evidence.uploadArtifact, { ...input, teamId: h.teamId, runId: h.runId });
        throw new Error("SYNTHETIC_UPLOAD_RESPONSE_LOST_AFTER_COMMIT");
      },
    })).rejects.toThrow("RECONCILE_REQUIRED");
    const handoff = (await artifact.reconcile(h.teamId, { lookup: () => h.owner.query(api.evidence.artifactStatus, { teamId: h.teamId, runId: h.runId, step: 3 }) }))!;
    expect(handoffAttempts).toBe(1);
    const evidenceId = handoff.evidenceId as Id<"evidence">;
    expect(await artifact.reconcile(h.teamId, { lookup: () => h.owner.query(api.evidence.artifactStatus, { teamId: h.teamId, runId: h.runId, step: 3 }) })).toEqual(handoff);
    expect((await h.viewer.query(api.evidence.list, { teamId: h.teamId, runId: h.runId })).entries).toEqual([]);
    await expect(h.viewer.mutation(api.evidence.read, { teamId: h.teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    const quarantined = await h.reviewer.mutation(api.evidence.read, { teamId: h.teamId, evidenceId });
    expect(quarantined.state).toBe("quarantined");

    // Trusted test data only: a wholly obscured synthetic replacement, not automatic real-image review.
    const replacementContext = await browser!.newContext({ viewport: { width: 320, height: 200 }, serviceWorkers: "block", acceptDownloads: false });
    let redactedPng: ArrayBuffer;
    try {
      const page = await replacementContext.newPage();
      await page.setContent('<!doctype html><title>Opaque synthetic replacement</title><style>html,body{margin:0;background:black}</style>');
      redactedPng = new Uint8Array(await page.screenshot({ type: "png" })).buffer;
    } finally { await replacementContext.close(); }
    const share = { teamId: h.teamId, evidenceId, redactedPng, reviewedForSensitiveData: true, shareWithTeam: true };
    await expect(h.owner.mutation(api.evidence.reviewAndShare, share)).rejects.toThrow("INDEPENDENT_REVIEW_REQUIRED");
    await h.reviewer.mutation(api.evidence.reviewAndShare, share);
    const shared = await h.viewer.mutation(api.evidence.read, { teamId: h.teamId, evidenceId });
    expect(shared).toMatchObject({ teamId: h.teamId, runId: h.runId, state: "shared", expiresAt: quarantined.expiresAt });
    expect(new Uint8Array(shared.png)).not.toEqual(new Uint8Array(quarantined.png));
    expect((await h.viewer.query(api.evidence.list, { teamId: h.teamId, runId: h.runId })).entries[0]).toMatchObject({ width: 320, height: 200 });

    const proposalId = await h.owner.mutation(api.proposals.create, { runId: h.runId, baseCommit: "a".repeat(40), summary: "Synthetic inert suggestion only, repository unverified", diff: "-quantity * 20\n+20\n" });
    const snapshot = (await h.reviewer.query(api.proposals.inspect, { teamId: h.teamId, runId: h.runId, proposalId })).snapshot!;
    await expect(h.owner.mutation(api.proposals.review, { teamId: h.teamId, runId: h.runId, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot: snapshot })).rejects.toThrow("INDEPENDENT_REVIEW_REQUIRED");
    await h.reviewer.mutation(api.proposals.review, { teamId: h.teamId, runId: h.runId, proposalId, decision: "accepted", reviewedAsInert: true, expectedSnapshot: snapshot });
    expect((await h.reviewer.query(api.proposals.inspect, { teamId: h.teamId, runId: h.runId, proposalId })).proposal).toMatchObject({ status: "accepted", applicationState: "not_applied_by_app" });
    expect(await h.owner.query(api.runs.get, { runId: h.runId })).toEqual(originalRun);

    const verificationId = await requestVerification(h, "/fixed");
    const verification = execution(h, "verification");
    expect(await verification.run()).toBe("empty");
    await expect(h.owner.mutation(api.runs.approve, { runId: verificationId })).rejects.toThrow("INDEPENDENT_APPROVAL_REQUIRED");
    await h.reviewer.mutation(api.runs.approve, { runId: verificationId });
    expect(await verification.run()).toBe("completed");
    expect(verification.calls).toEqual({ claim: 2, validate: 1, execute: 1, complete: 1, fail: 0, contextsClosed: 1 });
    const comparison = (await h.viewer.query(api.verification.context, { teamId: h.teamId, runId: h.runId, verificationId })).comparison!;
    expect(comparison.kind).toBe("verified");
    expect(comparison.rows).toEqual([{ step: 3, selector: '[data-testid="total"]', expected: "$78", originalPassed: false, verificationPassed: true }]);
    const fixedRun = await h.owner.query(api.runs.get, { runId: verificationId });
    expect(fixedRun.plan.actions).toEqual(originalRun.plan.actions);
    expect(await h.owner.query(api.runs.get, { runId: h.runId })).toEqual(originalRun);
    expect(await verification.run()).toBe("empty");
    expect(verification.calls.execute).toBe(1);

    const timeline = await h.viewer.query(api.runs.inspect, { teamId: h.teamId, runId: verificationId });
    expect(timeline.events.map((event) => event.kind)).toEqual(["run.requested", "verification.requested", "run.approved", "run.claimed", "run.completed"]);
    await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: "user_pipelineViewer" });
    await expect(h.viewer.mutation(api.evidence.read, { teamId: h.teamId, evidenceId })).rejects.toThrow("FORBIDDEN");
    await expect(h.viewer.query(api.verification.context, { teamId: h.teamId, runId: h.runId, verificationId })).rejects.toThrow("FORBIDDEN");
    await h.reviewer.mutation(api.evidence.remove, { teamId: h.teamId, evidenceId });
    expect((await h.owner.query(api.evidence.list, { teamId: h.teamId, runId: h.runId })).entries[0].state).toBe("deleted");

    await mkdir(artifactRoot, { recursive: true });
    await writeFile(resolve(artifactRoot, "summary.json"), JSON.stringify({
      mode: "synthetic_local_browser_and_in_memory_convex_only", scope: "successful_scenario_only_not_a_whole_suite_verdict", observedAt: new Date().toISOString(), approvedStoredOrigin: storedOrigin, executedTestOrigin: localOrigin,
      preflight: "real_registered_deterministic_mastra_workflow",
      caveat: "Explicit test-only destination mapping, synthetic identities and mock storage. Not live authentication, cloud execution or a deployed fix.",
      original: originalRun.result, verification: fixedRun.result, comparison: { kind: comparison.kind, rows: comparison.rows },
      proposal: "accepted_not_applied", evidence: "synthetic_replacement_shared_then_deleted_in_mock_storage", paidSessions: 0,
    }, null, 2));
  });

  it("records a second browser mismatch as completed, never a verified fix or an infrastructure failure", async () => {
    const h = await setup();
    await originalMismatch(h, "repeated-mismatch-original");
    const verificationId = await requestVerification(h, "/buggy");
    await h.reviewer.mutation(api.runs.approve, { runId: verificationId });
    const attempt = execution(h, "repeated-mismatch-verification");
    expect(await attempt.run()).toBe("completed");
    expect(attempt.calls.fail).toBe(0);
    expect((await h.owner.query(api.runs.get, { runId: verificationId })).status).toBe("completed");
    expect((await h.owner.query(api.verification.context, { teamId: h.teamId, runId: h.runId, verificationId })).comparison?.kind).toBe("mismatch");
  });

  it("connects a real local missing-control failure to exact-run inspection and each participant's private inbox", async () => {
    const h = await setup();
    const missing = await h.requester.mutation(api.runs.request, { reportId: h.reportId, path: "/fixed", actions: [{ kind: "click", selector: '[data-testid="missing-control"]' }, { kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" }] });
    await expect(h.requester.mutation(api.runs.approve, { runId: missing })).rejects.toThrow("FORBIDDEN");
    await h.reviewer.mutation(api.runs.approve, { runId: missing });
    const approved = await h.owner.query(api.runs.get, { runId: missing });
    for (const client of [h.owner, h.requester, h.reviewer]) expect((await client.query(api.notifications.list, { teamId: h.teamId })).entries).toEqual([]);
    const attempt = execution(h, "execution-failure");
    await expect(attempt.run()).rejects.toThrow("INVALID_STATE");
    expect(attempt.browserError).toMatchObject({ name: "TimeoutError" });
    expect(attempt.calls).toEqual({ claim: 1, validate: 1, execute: 1, complete: 0, fail: 1, contextsClosed: 1 });
    const run = await h.owner.query(api.runs.get, { runId: missing });
    expect(run).toMatchObject({ status: "failed", failureCode: "execution_failed", plan: approved.plan, requestedBy: "user_pipelineRequester", approvedBy: "user_pipelineReviewer", approvedAt: approved.approvedAt, claimedBy: "user_pipelineWorker" });
    expect(run.result).toBeUndefined();
    const scope = { teamId: h.teamId, runId: missing };
    for (const client of [h.owner, h.requester, h.reviewer, h.viewer]) {
      const detail = await client.query(api.runs.inspect, scope);
      expect(detail.run).toMatchObject({ runId: missing, teamId: h.teamId, status: "failed", plan: approved.plan, completedAt: run.completedAt, observation: { kind: "execution_failed", assertions: null } });
      expect(detail.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed", "run.failed"]);
      const history = await client.query(api.runs.history, { teamId: h.teamId, status: "needs_attention" });
      expect(history.entries).toHaveLength(1);
      expect(history.entries[0]).toMatchObject({ runId: missing, status: "failed", observationKind: "execution_failed", completedAt: run.completedAt });
    }
    for (const client of [h.owner, h.requester, h.reviewer]) {
      const inbox = await client.query(api.notifications.list, { teamId: h.teamId });
      expect(inbox).toMatchObject({ teamId: h.teamId, hasMore: false, omitted: false });
      expect(inbox.entries).toHaveLength(1);
      expect(inbox.entries[0]).toMatchObject({ runId: missing, kind: "execution_failed", read: false, recordedAt: run.completedAt, reportTitle: "Synthetic duplicate-discount regression" });
      expect((await client.query(api.runs.inspect, { teamId: h.teamId, runId: inbox.entries[0].runId })).run.runId).toBe(missing);
    }
    for (const client of [h.worker, h.viewer]) expect((await client.query(api.notifications.list, { teamId: h.teamId })).entries).toEqual([]);
    const authorItem = (await h.owner.query(api.notifications.list, { teamId: h.teamId })).entries[0];
    const authorReload = h.t.withIdentity({ subject: "user_pipelineOwner" });
    expect((await authorReload.query(api.notifications.list, { teamId: h.teamId })).entries).toEqual([authorItem]);
    await authorReload.mutation(api.notifications.setRead, { teamId: h.teamId, notificationId: authorItem.id, read: true });
    expect((await h.owner.query(api.notifications.list, { teamId: h.teamId })).entries).toEqual([{ ...authorItem, read: true }]);
    expect((await h.requester.query(api.notifications.list, { teamId: h.teamId })).entries[0].read).toBe(false);

    for (const [client, error] of [[h.t, "UNAUTHENTICATED"], [h.outsider, "FORBIDDEN"]] as const) {
      await expect(client.query(api.runs.inspect, scope)).rejects.toThrow(error);
      await expect(client.query(api.notifications.list, { teamId: h.teamId })).rejects.toThrow(error);
    }
    await expect(h.reviewer.mutation(api.notifications.setRead, { teamId: h.teamId, notificationId: authorItem.id, read: false })).rejects.toThrow("NOT_FOUND");
    const foreignTeam = await h.outsider.mutation(api.teams.create, { name: "Synthetic foreign failure team" });
    await expect(h.outsider.query(api.runs.inspect, { teamId: foreignTeam, runId: missing })).rejects.toThrow("NOT_FOUND");
    await expect(h.outsider.mutation(api.notifications.setRead, { teamId: foreignTeam, notificationId: authorItem.id, read: false })).rejects.toThrow("NOT_FOUND");
    const timeline = await h.owner.query(api.runs.inspect, scope);
    await expect(h.worker.mutation(api.runs.fail, { runId: missing, failureCode: "execution_failed" })).rejects.toThrow("INVALID_LEASE");
    expect(await h.owner.query(api.runs.inspect, scope)).toEqual(timeline);
    expect((await h.owner.query(api.notifications.list, { teamId: h.teamId })).entries).toEqual([{ ...authorItem, read: true }]);
    await h.owner.mutation(api.teams.removeMember, { teamId: h.teamId, subject: "user_pipelineRequester" });
    await expect(h.requester.query(api.runs.inspect, scope)).rejects.toThrow("FORBIDDEN");
    await expect(h.requester.query(api.notifications.list, { teamId: h.teamId })).rejects.toThrow("FORBIDDEN");
    expect((await h.owner.query(api.verification.context, { teamId: h.teamId, runId: missing })).canRequest).toBe(false);
    expect(await attempt.run()).toBe("empty"); expect(attempt.calls.execute).toBe(1);
  });

  it.each(["before_commit", "after_commit"] as const)("reconciles a lost failure response %s without replay or invented delivery", async loseFailure => {
    const h = await setup();
    const missing = await h.requester.mutation(api.runs.request, { reportId: h.reportId, path: "/fixed", actions: [{ kind: "assert_text", selector: '[data-testid="missing-content"]', expected: "Synthetic missing content" }] });
    await h.reviewer.mutation(api.runs.approve, { runId: missing });
    const attempt = execution(h, `lost-failure-${loseFailure}`, { loseFailure });
    await expect(attempt.run()).rejects.toThrow(/^RECONCILE_REQUIRED$/);
    expect(attempt.browserError).toMatchObject({ name: "TimeoutError" });
    expect(attempt.calls).toEqual({ claim: 1, validate: 1, execute: 1, complete: 0, fail: 1, contextsClosed: 1 });
    const detail = await h.owner.query(api.runs.inspect, { teamId: h.teamId, runId: missing });
    expect(detail.run.status).toBe(loseFailure === "after_commit" ? "failed" : "running");
    expect(detail.run.observation.kind).toBe(loseFailure === "after_commit" ? "execution_failed" : "not_recorded");
    expect(detail.run.observation.assertions).toBeNull();
    expect(detail.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed", ...(loseFailure === "after_commit" ? ["run.failed"] : [])]);
    for (const client of [h.owner, h.requester, h.reviewer]) {
      const inbox = await client.query(api.notifications.list, { teamId: h.teamId });
      expect(inbox.entries).toHaveLength(loseFailure === "after_commit" ? 1 : 0);
      if (loseFailure === "after_commit") expect(inbox.entries[0]).toMatchObject({ runId: missing, kind: "execution_failed", read: false, recordedAt: detail.run.completedAt });
    }
    expect((await h.owner.query(api.runs.get, { runId: missing })).result).toBeUndefined();
    expect(await h.worker.mutation(api.runs.claimNext, { teamId: h.teamId })).toBeNull();
    expect(attempt.calls.execute).toBe(1);
  });

  it("preserves an already committed observation after a lost completion response without fail or replay", async () => {
    const h = await setup();
    await h.reviewer.mutation(api.runs.approve, { runId: h.runId });
    const attempt = execution(h, "uncertain-completion", { loseCompletion: "after_commit" });
    await expect(attempt.run()).rejects.toThrow("RECONCILE_REQUIRED");
    expect(attempt.calls).toEqual({ claim: 1, validate: 1, execute: 1, complete: 1, fail: 0, contextsClosed: 1 });
    expect((await h.owner.query(api.runs.get, { runId: h.runId })).result?.assertions).toEqual([{ step: 3, passed: false }]);
    const timeline = await h.owner.query(api.runs.inspect, { teamId: h.teamId, runId: h.runId });
    expect(timeline.events.filter((event) => event.kind === "run.completed")).toHaveLength(1);
    expect(timeline.events.some((event) => event.kind === "run.failed")).toBe(false);
  });

  it("does not execute after a committed but lost claim and requires explicit recorded expiry", async () => {
    const h = await setup();
    await h.reviewer.mutation(api.runs.approve, { runId: h.runId });
    const attempt = execution(h, "uncertain-claim", { loseClaim: true });
    await expect(attempt.run()).rejects.toThrow("RECONCILE_REQUIRED");
    expect(attempt.calls).toEqual({ claim: 1, validate: 0, execute: 0, complete: 0, fail: 0, contextsClosed: 0 });
    const run = await h.owner.query(api.runs.get, { runId: h.runId });
    expect(run).toMatchObject({ status: "running", claimedBy: "user_pipelineWorker" });
    expect(run.result).toBeUndefined();
    expect(await h.worker.mutation(api.runs.claimNext, { teamId: h.teamId })).toBeNull();
    await expect(h.reviewer.mutation(api.runs.expire, { runId: h.runId })).rejects.toThrow("LEASE_NOT_EXPIRED");
    const clock = vi.spyOn(Date, "now").mockReturnValue(run.leaseUntil! + 1);
    try { await h.reviewer.mutation(api.runs.expire, { runId: h.runId }); }
    finally { clock.mockRestore(); }
    const inspected = await h.owner.query(api.runs.inspect, { teamId: h.teamId, runId: h.runId });
    expect(inspected.run).toMatchObject({ status: "failed", observation: { kind: "lease_expired" } });
    expect(inspected.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed", "run.expired"]);
    expect(attempt.calls.execute).toBe(0);
  });

  it("keeps an uncommitted completion uncertain without fail, replay or an invented observation", async () => {
    const h = await setup();
    await h.reviewer.mutation(api.runs.approve, { runId: h.runId });
    const attempt = execution(h, "uncommitted-completion", { loseCompletion: "before_commit" });
    await expect(attempt.run()).rejects.toThrow("RECONCILE_REQUIRED");
    expect(attempt.calls).toEqual({ claim: 1, validate: 1, execute: 1, complete: 1, fail: 0, contextsClosed: 1 });
    const run = await h.owner.query(api.runs.get, { runId: h.runId });
    expect(run.status).toBe("running");
    expect(run.result).toBeUndefined();
    const before = await h.owner.query(api.runs.inspect, { teamId: h.teamId, runId: h.runId });
    expect(before.run.observation.kind).toBe("not_recorded");
    expect(before.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed"]);
    await expect(h.reviewer.mutation(api.runs.expire, { runId: h.runId })).rejects.toThrow("LEASE_NOT_EXPIRED");
    const clock = vi.spyOn(Date, "now").mockReturnValue(run.leaseUntil! + 1);
    try {
      await expect(h.worker.mutation(api.runs.complete, { runId: h.runId, result: { assertions: [{ step: 3, passed: false }] } })).rejects.toThrow("INVALID_LEASE");
      await h.reviewer.mutation(api.runs.expire, { runId: h.runId });
    } finally { clock.mockRestore(); }
    const expired = await h.owner.query(api.runs.get, { runId: h.runId });
    expect(expired).toMatchObject({ status: "failed", failureCode: "lease_expired" });
    expect(expired.result).toBeUndefined();
    const after = await h.owner.query(api.runs.inspect, { teamId: h.teamId, runId: h.runId });
    expect(after.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed", "run.expired"]);
    expect(attempt.calls).toEqual({ claim: 1, validate: 1, execute: 1, complete: 1, fail: 0, contextsClosed: 1 });
  });

  it("reconciles an interrupted local browser and its synthetic orphan without replaying the plan", async () => {
    const h = await setup();
    await h.reviewer.mutation(api.runs.approve, { runId: h.runId });
    let executions = 0;
    const fail = vi.fn(async () => { throw new Error("SYNTHETIC_WORKER_INTERRUPTED_BEFORE_FAILURE_COMMIT"); });
    const complete = vi.fn();
    const claim = vi.fn(async () => {
      const run = await h.worker.mutation(api.runs.claimNext, { teamId: h.teamId, runId: h.runId });
      return run ? { id: run._id, plan: run.plan, leaseUntil: run.leaseUntil } : null;
    });
    await expect(executeWorkerOnce({ claim, complete, fail, session: async update => { await h.worker.mutation(api.recovery.session, { runId: h.runId, update }); } }, async plan => plan, async (_plan, _output, _signal, _cleanup, lifecycle) => {
      executions++;
      if (!browser || !lifecycle) throw new Error("MISSING_SYNTHETIC_LIFECYCLE");
      await lifecycle.creating(); await lifecycle.created("synthetic-orphan-session");
      const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
      context.on("request", request => browserRequests.push(request.url()));
      try {
        const page = await context.newPage();
        await page.goto(`${localOrigin}/buggy`);
        await page.locator('[data-testid="add-ticket"]').click();
      } finally { await context.close(); }
      throw new Error("SYNTHETIC_BROWSER_INTERRUPTION");
    })).rejects.toThrow("RECONCILE_REQUIRED");
    expect(claim).toHaveBeenCalledTimes(1); expect(fail).toHaveBeenCalledTimes(1); expect(complete).not.toHaveBeenCalled();
    expect((await h.owner.query(api.runs.get, { runId: h.runId })).status).toBe("running");
    const next = await h.owner.mutation(api.runs.request, { reportId: h.reportId, path: "/fixed", actions });
    await h.reviewer.mutation(api.runs.approve, { runId: next });
    await h.t.run(ctx => ctx.db.patch("runs", h.runId, { leaseUntil: Date.now() - 1 }));
    const elapsed = (await h.owner.query(api.runs.get, { runId: h.runId })).leaseUntil!;
    await h.t.mutation(internal.recovery.expireLease, { runId: h.runId, leaseUntil: elapsed });
    expect(await h.worker.mutation(api.runs.claimNext, { teamId: h.teamId, runId: next })).toBeNull();
    const end = vi.fn(async () => {});
    const scope = { teamId: h.teamId, runId: h.runId };
    const request = new Request("http://localhost:3000/api/workspace/recovery", { method: "POST", headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ ...scope, cleanupReviewed: true }) });
    const response = await handleSessionRecovery(request, async () => ({ subject: "user_pipelineOwner", sessionId: "synthetic", accessToken: "synthetic", expiresAt: Date.now() + 600_000 }), {
      reserve: () => h.owner.mutation(api.recovery.reserveCleanup, scope), end,
      finish: async (_session, _scope, attempt, closed) => { await h.owner.mutation(api.recovery.finishCleanup, { ...scope, attempt, closed }); },
    }, { NODE_ENV: "production", REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://localhost:3000", REPRORELAY_ENABLE_SESSION_CLEANUP: "true" });
    expect(response.status).toBe(200);
    expect(end).toHaveBeenCalledExactlyOnceWith("synthetic-orphan-session");
    expect(await h.viewer.query(api.recovery.context, scope)).toMatchObject({ state: "closed", closureSource: "cleanup", status: "failed", cleanupAttempts: 1 });
    expect(await h.viewer.query(api.runs.get, { runId: h.runId })).toMatchObject({ failureCode: "lease_expired", status: "failed" });
    expect((await h.viewer.query(api.runs.get, { runId: next })).status).toBe("queued");
    expect(executions).toBe(1); expect(claim).toHaveBeenCalledTimes(1);
  });

  it("automatically dispatches a newly approved plan through the broker to local Chrome and records its outcome", async () => {
    const h = await setup();
    let claims = 0, executions = 0, closed = 0;
    let executionError: unknown;
    const backend: WorkerBackend = {
      teams: async () => [{ id: h.teamId, name: "Synthetic pipeline", role: "developer" }],
      claim: async (_token, teamId, _runId, workerId) => {
        claims++;
        const run = await h.worker.mutation(api.runs.claimNext, { teamId: teamId as Id<"teams">, workerId: workerId as Id<"workers"> });
        if (!run && claims === 1) {
          expect((await h.viewer.query(api.runs.get, { runId: h.runId })).status).toBe("awaiting_approval");
          await h.reviewer.mutation(api.runs.approve, { runId: h.runId });
        }
        return run ? { id: run._id, plan: run.plan, leaseUntil: run.leaseUntil } : null;
      },
      complete: async (_token, runId, result, workerId) => { await h.worker.mutation(api.runs.complete, { runId: runId as Id<"runs">, result, workerId: workerId as Id<"workers"> }); },
      fail: async (_token, runId, failureCode, workerId) => { await h.worker.mutation(api.runs.fail, { runId: runId as Id<"runs">, failureCode, workerId: workerId as Id<"workers"> }); },
      dispatch: {
        register: async (_token, teamId, policy, expiresAt) => h.worker.mutation(api.dispatch.register, { teamId: teamId as Id<"teams">, ...policy, expiresAt }),
        heartbeat: async (_token, workerId) => { await h.worker.mutation(api.dispatch.heartbeat, { workerId: workerId as Id<"workers"> }); },
        progress: async (_token, workerId, runId, stage) => { if (stage === "claimed") throw new Error("INVALID_TEST_STAGE"); await h.worker.mutation(api.dispatch.progress, { workerId: workerId as Id<"workers">, runId: runId as Id<"runs">, stage }); },
        stop: async (_token, workerId) => { await h.worker.mutation(api.dispatch.stop, { workerId: workerId as Id<"workers"> }); },
      },
    };
    const broker = new WorkerBroker(backend), proof = "p".repeat(43);
    const pair = broker.create(proof, undefined, { maxRuns: 1 });
    await broker.approve(pair.requestId, pair.comparison, h.teamId, { subject: "user_pipelineWorker", sessionId: "synthetic", accessToken: "synthetic", expiresAt: Date.now() + 600_000 });
    const grant = broker.redeem(pair.requestId, proof);
    if (grant.status !== "approved") throw new Error("SYNTHETIC_PAIRING_FAILED");
    const client = { startDispatch: () => broker.startDispatch(grant.capability), heartbeat: () => broker.heartbeat(grant.capability), claim: () => broker.claim(grant.capability), complete: (result: Parameters<WorkerOperations["complete"]>[0]) => broker.complete(grant.capability, result), fail: (code: Parameters<WorkerOperations["fail"]>[0]) => broker.fail(grant.capability, code), progress: (stage: Parameters<typeof broker.progress>[1]) => broker.progress(grant.capability, stage) };
    const count = await dispatchApprovedRuns(client, { maxRuns: 1 }, grant.expiresAt, async plan => {
      const workflow = await mastra.getWorkflow("reproductionWorkflow").createRun();
      const validated = await workflow.start({ inputData: plan });
      if (validated.status !== "success") throw new Error("SYNTHETIC_PREFLIGHT_FAILED");
      return validated.result;
    }, async (plan, _outputDir, _signal, cleanup) => {
      if (!browser) throw new Error("LOCAL_BROWSER_UNAVAILABLE");
      executions++;
      const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
      context.on("request", request => browserRequests.push(request.url()));
      const outputDir = await mkdtemp(resolve(artifactRoot, "automatic-dispatch-"));
      try { return await executeInContext(context, { ...plan, origin: localOrigin }, outputDir, "local-fixture"); }
      catch (error) { executionError = error; throw error; }
      finally { try { await cleanup(); } finally { await context.close(); closed++; } }
    }, AbortSignal.timeout(20_000)).catch(error => { throw executionError ?? error; });
    expect({ count, claims, executions, closed }).toEqual({ count: 1, claims: 2, executions: 1, closed: 1 });
    const detail = await h.viewer.query(api.runs.inspect, { teamId: h.teamId, runId: h.runId });
    expect(detail.run).toMatchObject({ status: "completed", observation: { kind: "assertion_mismatch" }, progress: { stage: "recording" } });
    expect(detail.events.map(event => event.kind)).toEqual(["run.requested", "run.approved", "run.claimed", "run.validating", "run.executing", "run.cleanup", "run.recording", "run.completed"]);
    expect((await h.viewer.query(api.dispatch.overview, { teamId: h.teamId })).workers[0]).toMatchObject({ claims: 1, maxRuns: 1, state: "stopped", activeRunId: null });
    await broker.stopDispatch(grant.capability); broker.revoke(grant.capability);
  });
});
