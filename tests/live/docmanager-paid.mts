// Explicit operator-only public acceptance. No stored ReproRelay run or independent approval is fabricated.
import { mkdir, open, writeFile } from "node:fs/promises";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { AnchorBrowser } from "../../src/lib/integrations/anchor";
import { checkPublicDns, requestAllowed } from "../../src/lib/integrations/network-policy";
import { observePaidSession } from "./paid-session-lifecycle";
import { downloadAnchorRecording } from "./anchor-recording-download";
import { SessionDiagnostics, checkDocManagerPage, watchDiagnosticPageErrors } from "./docmanager-diagnostics";
import { createHomepageDiagnostic, RELOAD_BUDGET_MS } from "./diagnostic-reload";

const origin = "https://docmanager.rohansrma.me";
const directory = "artifacts/paid-docmanager-60s";
const args = process.argv.slice(2);
const execute = args.includes("--execute-additional-attempt");
const recording = args.includes("--record");
const reloadApproved = args.includes("--allow-homepage-reload-once");
const minimumMs = 65_000;
let stage = "configuration";
let browser: Browser | undefined;
let context: BrowserContext | undefined;
let page: Page | undefined;
const controller = new AbortController();
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(150_000)]);
const cancel = () => controller.abort();
const homepage = createHomepageDiagnostic({
  origin, reloadApproved,
  onInitialFailure: async failure => {
    await diagnostics.check("homepage_main", async () => false).catch(() => {});
    const evidence = { ...failure, pageErrors: summary.pageErrors, hydrationErrors: summary.hydrationErrors };
    await writeFile(`${directory}/homepage-initial-failure.json`, JSON.stringify(evidence) + "\n", { flag: "wx" });
  },
});
const summary = {
  scope: "paid public DocManager browser acceptance, not a stored ReproRelay workflow run",
  origin,
  result: "not verified",
  stage: "not started",
  createAttempts: 0,
  createHttpStatus: null as number | null,
  deleteAttempts: 0,
  deleteHttpStatus: null as number | null,
  checks: [] as ReturnType<SessionDiagnostics["snapshot"]>["checks"],
  failures: [] as ReturnType<SessionDiagnostics["snapshot"]>["failures"],
  connected: false,
  createdAt: null as string | null,
  durationMs: 0,
  observationComplete: false,
  minimumDurationMet: false,
  cleanupConfirmed: false,
  pageErrors: 0,
  hydrationErrors: 0,
  blockedCrossOrigin: 0,
  blockedNonRead: 0,
  formSubmissions: 0,
  applicationWrites: 0,
  recordingRequested: recording,
  recordingPlaybackVerified: false,
  recordingRetained: true,
  recordingDownload: "not checked",
  recordingBytes: 0,
  automaticRetry: false,
  homepageReload: homepage.receipt,
};
const diagnostics = new SessionDiagnostics(event => {
  Object.assign(summary, diagnostics.snapshot());
  console.log(JSON.stringify({ progress: "diagnostic failure", ...event }));
});
const providerHttp: typeof fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const create = init?.method === "POST" && url.pathname === "/v1/sessions";
  const remove = init?.method === "DELETE" && /^\/v1\/sessions\/[^/]+$/.test(url.pathname);
  if (url.origin !== "https://api.anchorbrowser.io" || !create && !remove) throw new Error("UNEXPECTED_PROVIDER_REQUEST");
  if (create) { summary.createAttempts++; if (summary.createAttempts !== 1) throw new Error("NO_CREATE_RETRY"); }
  else summary.deleteAttempts++;
  const response = await fetch(input, { ...init, redirect: "error" });
  if (create) summary.createHttpStatus = response.status; else summary.deleteHttpStatus = response.status;
  return response;
};

async function run() {
  if (args.some(arg => !["--execute-additional-attempt", "--record", "--allow-homepage-reload-once"].includes(arg)) || new Set(args).size !== args.length) throw new Error("INVALID_ARGUMENTS");
  if (!execute) {
    console.log(JSON.stringify({ scope: summary.scope, mode: "preflight only, no requests", configured: Boolean(process.env.ANCHORBROWSER_API_KEY), minimumMs, recordingRequested: recording, homepageReload: homepage.receipt, reloadBudgetMs: RELOAD_BUDGET_MS, requiresNewPaidApproval: true, providerCalls: 0 }));
    return;
  }
  if (!recording) throw new Error("EXPLICIT_RECORDING_REQUIRED_FOR_THIS_TEST");
  if (!process.env.ANCHORBROWSER_API_KEY) throw new Error("MISSING_ANCHORBROWSER_API_KEY");
  stage = "public DNS preflight";
  await checkPublicDns(origin);
  await mkdir(directory, { recursive: true });
  stage = "reserve separately approved second attempt";
  const marker = await open(`${directory}/additional-attempt.json`, "wx");
  await marker.writeFile(JSON.stringify({ reservedAt: new Date().toISOString(), minimumMs, recordingRequested: recording, homepageReload: homepage.receipt, maximumCreates: 1, automaticRetry: false }) + "\n");
  await marker.sync(); await marker.close();
  const anchor = new AnchorBrowser(process.env.ANCHORBROWSER_API_KEY, providerHttp);
  process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  stage = "create one additional paid session";
  const session = await anchor.createSession(origin, signal, { recording });
  summary.createdAt = new Date().toISOString();
  console.log(JSON.stringify({ progress: "paid session created", minimumSeconds: 65, httpStatus: summary.createHttpStatus }));
  const outcome = await observePaidSession({
    minimumMs,
    signal,
    check: async window => {
      stage = "connect isolated cloud browser";
      await diagnostics.check("browser_setup", async () => {
        browser = await chromium.connectOverCDP(session.cdpUrl, { timeout: 15_000 });
        summary.connected = true;
        context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false, viewport: { width: 1440, height: 900 } });
        context.setDefaultTimeout(10_000); context.setDefaultNavigationTimeout(20_000);
        await context.route("**/*", route => {
          const request = route.request();
          if (requestAllowed(request.url(), request.method(), origin)) return route.continue();
          if (["GET", "HEAD"].includes(request.method())) summary.blockedCrossOrigin++; else summary.blockedNonRead++;
          return route.abort("blockedbyclient");
        });
        await context.routeWebSocket("**/*", socket => socket.close());
        context.on("page", child => {
          child.on("download", download => { void download.cancel(); });
          child.on("popup", popup => { void popup.close(); });
          child.on("dialog", dialog => { void dialog.dismiss(); });
          watchDiagnosticPageErrors(child, diagnostics);
        });
        page = await context.newPage();
        await page.bringToFront();
        return true;
      });
      if (!page) throw new Error("BROWSER_UNAVAILABLE");
      const activePage = page;
      await checkDocManagerPage(activePage, origin, diagnostics, async () => {
        const passed = await homepage.inspect(activePage, window);
        if (homepage.receipt.initialFailure) throw new Error("DIAGNOSTIC_CHECK_FAILED");
        await diagnostics.check("homepage_main", async () => passed);
      });
      stage = "public navigation completed";
    },
    heartbeat: async () => {
      diagnostics.observing();
      if (!page || page.isClosed()) throw new Error("BROWSER_UNAVAILABLE");
      await page.title();
    },
    onFailure: failure => diagnostics.reportLifecycleFailure(failure),
    onTick: elapsedMs => console.log(JSON.stringify({ progress: "paid observation active", elapsedSeconds: Math.floor(elapsedMs / 1000) })),
    close: async () => {
      await Promise.race([Promise.allSettled([context?.close(), browser?.close()]), new Promise(resolve => setTimeout(resolve, 5000))]);
      await anchor.endSession(session.id);
    },
  });
  Object.assign(summary, diagnostics.snapshot());
  summary.durationMs = outcome.durationMs;
  summary.observationComplete = outcome.observationComplete;
  summary.minimumDurationMet = outcome.minimumDurationMet;
  summary.cleanupConfirmed = outcome.cleanupConfirmed;
  summary.result = !outcome.cleanupConfirmed ? "cleanup failed" : !outcome.minimumDurationMet ? "duration not verified" : !outcome.checksPassed ? "diagnostic checks failed" : summary.pageErrors > 0 ? "JavaScript errors observed" : "passed";
  summary.stage = summary.failures[0]?.stage ?? stage;
  // Ending the browser session stops usage; no recording DELETE endpoint is called.
  // Keep the reference private so read-only retrieval can be continued without another paid browser.
  await writeFile(`${directory}/operator-session-reference.json`, JSON.stringify({ sessionId: session.id }) + "\n", { mode: 0o600, flag: "wx" });
  if (outcome.cleanupConfirmed) {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const downloaded = await downloadAnchorRecording(session.id, process.env.ANCHORBROWSER_API_KEY, `${directory}/docmanager-recording.mp4`);
        summary.recordingDownload = downloaded.state;
        summary.recordingBytes = downloaded.bytes;
        if (downloaded.state === "saved" || ![202, 400, 404, 409].includes(downloaded.status)) break;
      } catch { summary.recordingDownload = "unavailable, details withheld"; break; }
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
  await writeFile(`${directory}/additional-result.json`, JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary));
  process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel);
  if (summary.result !== "passed") process.exitCode = 1;
}
run().catch(() => {
  console.error(JSON.stringify({ result: "not verified", stage, createAttempts: summary.createAttempts, createHttpStatus: summary.createHttpStatus, deleteAttempts: summary.deleteAttempts, deleteHttpStatus: summary.deleteHttpStatus, details: "withheld", automaticRetry: false }));
  process.exitCode = 1;
});
