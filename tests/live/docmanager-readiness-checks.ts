import type { BrowserContext } from "playwright";
import { buildPlan } from "../../src/lib/domain/plan";
import { requestAllowed } from "../../src/lib/integrations/network-policy";

export const docManagerPlan = buildPlan({
  version: 1,
  origin: "https://docmanager.rohansrma.me",
  path: "/",
  actions: [
    { kind: "click", selector: '[data-testid="home-sign-in"]' },
    { kind: "assert_text", selector: '[data-testid="login-heading"]', expected: "Welcome back" },
  ],
});

/** Public diagnosis only: direct reads never click, submit, reload or execute the candidate plan. */
export async function inspectDocManagerPage(context: BrowserContext, path: "/" | "/login", timeoutMs = 20_000) {
  if (!["/", "/login"].includes(path) || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 20_000) throw new Error("INVALID_PREFLIGHT_BOUNDS");
  const result = {
    path,
    stage: "navigation",
    httpStatus: null as number | null,
    exactDestination: false,
    rendered: false,
    supportedHookReady: false,
    pageErrors: 0,
    hydrationErrors: 0,
    blockedCrossOrigin: 0,
    blockedNonRead: 0,
    failedRequests: 0,
    ready: false,
  };
  await context.route("**/*", route => {
    const request = route.request();
    if (requestAllowed(request.url(), request.method(), docManagerPlan.origin)) return route.fallback();
    if (["GET", "HEAD"].includes(request.method())) result.blockedCrossOrigin++;
    else result.blockedNonRead++;
    return route.abort("blockedbyclient");
  });
  await context.routeWebSocket("**/*", socket => socket.close());
  context.on("page", page => {
    if (context.pages()[0] !== page) { void page.close(); return; }
    page.on("download", download => { void download.cancel(); });
    page.on("dialog", dialog => { void dialog.dismiss(); });
    page.on("pageerror", error => {
      result.pageErrors++;
      if (/Minified React error #418/.test(error.message)) result.hydrationErrors++;
    });
    page.on("requestfailed", () => { result.failedRequests++; });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  page.setDefaultNavigationTimeout(20_000);
  try {
    const response = await page.goto(`${docManagerPlan.origin}${path}`, { waitUntil: "domcontentloaded" });
    result.httpStatus = response?.status() ?? null;
    const destination = new URL(page.url());
    result.exactDestination = destination.origin === docManagerPlan.origin && destination.pathname === path && !destination.search && !destination.hash;
    if (result.httpStatus !== 200 || !result.exactDestination) return result;
    result.stage = "client rendering";
    const content = path === "/" ? page.getByRole("main") : page.getByRole("heading", { name: "Welcome back", exact: true });
    await content.waitFor({ state: "visible" });
    result.rendered = true;
    result.stage = "supported hook";
    const hook = page.locator(path === "/" ? '[data-testid="home-sign-in"]' : '[data-testid="login-heading"]');
    if (await hook.count() === 1 && await hook.isVisible()) {
      result.supportedHookReady = path === "/"
        ? await hook.getAttribute("href") === "/login"
        : (await hook.innerText()).trim() === "Welcome back";
    }
    result.ready = result.supportedHookReady && result.pageErrors === 0;
    result.stage = result.ready ? "ready for independent review" : result.pageErrors ? "client error" : "supported hook";
  } catch {
    // Only fixed stages, booleans and counts cross this boundary; no provider/page payloads or URLs.
  } finally {
    await page.close();
  }
  return result;
}
