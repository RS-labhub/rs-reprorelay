import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type BrowserContext } from "playwright";
import { AnchorBrowser, AnchorError } from "../integrations/anchor";
import { checkPublicDns, requestAllowed } from "../integrations/network-policy";
import { buildPlan, planSchema, safePath, validateResult, type ReproductionPlan, type RunResult } from "../domain/plan";
import { bounded, BROWSER_BUDGET_MS } from "../domain/worker";
import type { Browser } from "playwright";
import { createWorkerCapture, type ArtifactCapture } from "./worker-artifact";
import { assertReplayRecorderAvailable, PrivateReplayVideo, type ReplayVideoSink } from "./worker-video";
import type { SessionLifecycle } from "../domain/session-recovery";

/** Local mode is fixture-only; it cannot be selected through a Convex report or target. */
export async function executeInContext(context: BrowserContext, input: ReproductionPlan, outputDir: string, mode: "cloud" | "local-fixture" = "cloud", fixtureCapture?: ArtifactCapture): Promise<RunResult> {
  const plan = mode === "cloud" ? buildPlan(input) : planSchema.parse(input);
  if (mode === "local-fixture" && plan.origin !== "http://127.0.0.1:3100") throw new Error("Only the local test fixture is permitted");
  safePath(plan.path);
  const capture = mode === "cloud" ? await createWorkerCapture(outputDir, plan) : fixtureCapture;
  context.setDefaultTimeout(5000);
  context.setDefaultNavigationTimeout(15000);
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (!requestAllowed(request.url(), request.method(), plan.origin)) return route.abort("blockedbyclient");
    return route.continue();
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  context.on("page", (page) => {
    page.on("download", (download) => { void download.cancel(); });
    page.on("popup", (popup) => { void popup.close(); });
    page.on("dialog", (dialog) => { void dialog.dismiss(); });
  });
  if (!capture) await mkdir(outputDir, { recursive: true });
  const page = await context.newPage();
  const watchdog = setTimeout(() => { void context.close().catch(() => {}); }, 90_000);
  const assertions: RunResult["assertions"] = [];
  try {
    await page.goto(new URL(plan.path, plan.origin).href, { waitUntil: "domcontentloaded" });
    for (const [step, action] of plan.actions.entries()) {
      if (page.url() && new URL(page.url()).origin !== plan.origin) throw new Error("Origin boundary exceeded");
      const locator = page.locator(action.selector);
      if (action.kind === "click") await locator.click({ noWaitAfter: false });
      else {
        const observed = (await locator.innerText()).trim();
        assertions.push({ step, passed: observed === action.expected });
        // Raw observed text isn't sent to Convex; screenshot is local and may contain sensitive data.
        if (capture) {
          const png = await page.screenshot({ type: "png", animations: "disabled", timeout: 5000 });
          await capture.record(step, Uint8Array.from(png).buffer);
        } else await page.screenshot({ path: join(outputDir, `assertion-${step}.png`), animations: "disabled", timeout: 5000 });
      }
    }
    return validateResult(plan, { assertions });
  } finally {
    clearTimeout(watchdog);
    await page.close().catch(() => {});
  }
}

/** Abort stops waiting for an operation, while late resource creation is still disposed of. */
async function abortable<T>(start: () => Promise<T>, signal: AbortSignal, disposeLate?: (value: T) => Promise<unknown>): Promise<T> {
  if (signal.aborted) throw new AnchorError("execution_failed");
  return new Promise<T>((resolve, reject) => {
    const stopped = () => { signal.removeEventListener("abort", stopped); reject(new AnchorError("execution_failed")); };
    signal.addEventListener("abort", stopped, { once: true });
    void Promise.resolve().then(() => {
      if (signal.aborted) throw new AnchorError("execution_failed");
      return start();
    }).then((value) => {
      if (signal.aborted) {
        if (disposeLate) void bounded(Promise.resolve().then(() => disposeLate(value)), 15_000, "RECONCILE_REQUIRED").catch(() => {});
        reject(new AnchorError("execution_failed"));
      } else resolve(value);
    }, reject).finally(() => signal.removeEventListener("abort", stopped));
  });
}

export async function runWithAnchor(input: ReproductionPlan, outputDir: string, externalSignal?: AbortSignal, onCleanup?: () => Promise<void>, lifecycle?: SessionLifecycle, recording?: ReplayVideoSink): Promise<RunResult> {
  if (process.env.REPRORELAY_ENABLE_ANCHOR !== "true") throw new Error("Anchor execution is disabled; explicit operator opt-in is required");
  if (recording && process.env.REPRORELAY_ENABLE_REPLAY_VIDEO !== "true") throw new Error("Replay recording is disabled");
  if (recording) assertReplayRecorderAvailable();
  const signal = AbortSignal.any([AbortSignal.timeout(BROWSER_BUDGET_MS), ...(externalSignal ? [externalSignal] : [])]);
  const plan = buildPlan(input);
  await abortable(() => checkPublicDns(plan.origin), signal);
  const anchor = new AnchorBrowser(process.env.ANCHORBROWSER_API_KEY ?? "");
  const session = await abortable(() => anchor.createSession(plan.origin, signal, { lifecycle }), signal, async late => { await anchor.endSession(late.id); await lifecycle?.closed(); });
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let recorder: PrivateReplayVideo | undefined;
  let result: RunResult;
  let clip: ArrayBuffer | undefined;
  try {
  try {
    if (recording) recorder = await PrivateReplayVideo.create();
    browser = await abortable(() => chromium.connectOverCDP(session.cdpUrl, { timeout: 15000 }), signal, (late) => late.close());
    const connected = browser;
    context = await abortable(() => connected.newContext({ serviceWorkers: "block", acceptDownloads: false, ...recorder?.options() }), signal, (late) => late.close());
    const active = context;
    recorder?.observe(active);
    result = await abortable(() => executeInContext(active, plan, outputDir), signal);
  } finally {
    // A progress-write failure must never skip transport or paid-session cleanup.
    try { await onCleanup?.(); } finally {
    try {
      if (recorder && context) {
        await bounded(context.close(), 5000, "RECONCILE_REQUIRED");
        clip = await recorder.bytes();
      }
    } finally {
    // Browser transport teardown gets one shared five-second budget; vendor cleanup has an independent deadline.
    await bounded(Promise.allSettled([context?.close(), browser?.close()]), 5000, "RECONCILE_REQUIRED").catch(() => {});
    // A cleanup failure overrides the result: don't label an open paid session as success.
    try { await bounded(anchor.endSession(session.id), 15_000, "RECONCILE_REQUIRED"); await lifecycle?.closed(); }
    catch { throw new AnchorError("cleanup_failed"); }
    }
    }
  }
  if (recording) { if (!clip) throw new AnchorError("execution_failed"); await recording.save(clip); }
  return result;
  } finally {
    if (recorder) { try { await recorder.dispose(); } catch { throw new AnchorError("cleanup_failed"); } }
  }
}
