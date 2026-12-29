import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type BrowserContext } from "playwright";
import { AnchorBrowser, AnchorError } from "../integrations/anchor";
import { checkPublicDns, requestAllowed } from "../integrations/network-policy";
import { buildPlan, planSchema, safePath, validateResult, type ReproductionPlan, type RunResult } from "../domain/plan";

/** Local mode is fixture-only; it cannot be selected through a Convex report or target. */
export async function executeInContext(context: BrowserContext, input: ReproductionPlan, outputDir: string, mode: "cloud" | "local-fixture" = "cloud"): Promise<RunResult> {
  const plan = mode === "cloud" ? buildPlan(input) : planSchema.parse(input);
  if (mode === "local-fixture" && plan.origin !== "http://127.0.0.1:3100") throw new Error("Only the local test fixture is permitted");
  safePath(plan.path);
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
  const page = await context.newPage();
  await mkdir(outputDir, { recursive: true });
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
        await page.screenshot({ path: join(outputDir, `assertion-${step}.png`), animations: "disabled", timeout: 5000 });
      }
    }
    return validateResult(plan, { assertions });
  } finally {
    clearTimeout(watchdog);
    await page.close().catch(() => {});
  }
}

export async function runWithAnchor(input: ReproductionPlan, outputDir: string): Promise<RunResult> {
  if (process.env.REPRORELAY_ENABLE_ANCHOR !== "true") throw new Error("Anchor execution is disabled; explicit operator opt-in is required");
  const plan = buildPlan(input);
  await checkPublicDns(plan.origin);
  const anchor = new AnchorBrowser(process.env.ANCHORBROWSER_API_KEY ?? "");
  const session = await anchor.createSession(plan.origin);
  try {
    const browser = await chromium.connectOverCDP(session.cdpUrl, { timeout: 15000 });
    try {
      const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
      try { return await executeInContext(context, plan, outputDir); }
      finally { await context.close().catch(() => {}); }
    } finally { await browser.close().catch(() => {}); }
  } finally {
    // A cleanup failure overrides the result: don't label an open paid session as success.
    try { await anchor.endSession(session.id); }
    catch { throw new AnchorError("cleanup_failed"); }
  }
}
