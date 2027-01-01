import { test, expect, type Page } from "@playwright/test";
import { SessionDiagnostics, checkDocManagerPage, watchDiagnosticPageErrors, type DiagnosticEvent } from "../live/docmanager-diagnostics";
import { observePaidSession } from "../live/paid-session-lifecycle";

const origin = "http://127.0.0.1:3100";
const home = '<main><a href="/login">Sign In</a><a href="/login">Sign In</a></main>';

async function fixture(page: Page, homepage: string, status = 200) {
  const navigations: string[] = [];
  const events: DiagnosticEvent[] = [];
  const diagnostics = new SessionDiagnostics(event => events.push(event));
  watchDiagnosticPageErrors(page, diagnostics);
  page.setDefaultTimeout(2000);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (route.request().isNavigationRequest()) navigations.push(url.pathname);
    const body = url.pathname === "/login" ? "<main><h1>Welcome back</h1></main>" : url.pathname === "/docs" ? "<main><h1>Overview</h1></main>" : homepage;
    return route.fulfill({ status: url.pathname === "/" ? status : 200, contentType: "text/html", body });
  });
  return { diagnostics, events, navigations };
}

// The browser and its failures are real local Chrome; only the recording-window clock is simulated.
function observation(page: Page, diagnostics: SessionDiagnostics) {
  let elapsed = 0;
  let closes = 0;
  return {
    closes: () => closes,
    options: {
      check: () => checkDocManagerPage(page, origin, diagnostics),
      heartbeat: async () => { diagnostics.observing(); await page.title(); },
      close: async () => { closes++; await page.context().close(); },
      now: () => elapsed,
      wait: async (ms: number) => { elapsed += ms; },
      onFailure: (failure: Parameters<SessionDiagnostics["reportLifecycleFailure"]>[0]) => diagnostics.reportLifecycleFailure(failure),
    },
  };
}

test("HTTP 200 with missing client content reports the timeout immediately and preserves observation without replay", async ({ page }) => {
  const f = await fixture(page, "<h1>Synthetic page-load failure</h1>");
  const o = observation(page, f.diagnostics);
  let observedFailedPage = false;
  const outcome = await observePaidSession({ ...o.options, wait: async ms => {
    expect(f.events[0]).toMatchObject({ kind: "check_failed", name: "homepage main visible", stage: "homepage client rendering" });
    expect(o.closes()).toBe(0);
    expect(await page.getByRole("heading", { name: "Synthetic page-load failure" }).isVisible()).toBe(true);
    observedFailedPage = true;
    await o.options.wait(ms);
  } });
  expect(outcome).toMatchObject({ checksPassed: false, observationComplete: true, durationMs: 65000, minimumDurationMet: true, cleanupConfirmed: true });
  expect(f.diagnostics.snapshot().checks).toEqual([
    { name: "homepage HTTP 200", stage: "homepage HTTP response", kind: "http_response", passed: true },
    { name: "homepage main visible", stage: "homepage client rendering", kind: "client_render", passed: false },
  ]);
  expect(observedFailedPage).toBe(true);
  expect(f.navigations).toEqual(["/"]);
  expect(o.closes()).toBe(1);
});

test("uncaught JavaScript errors are counted without their payloads while rendered checks stay distinct", async ({ page }) => {
  const f = await fixture(page, `${home}<script>throw new Error('Minified React error #418; synthetic-private-marker')</script><script>throw new Error('https://private.invalid/?token=synthetic-private-marker')</script>`);
  const o = observation(page, f.diagnostics);
  const outcome = await observePaidSession(o.options);
  expect(outcome).toMatchObject({ checksPassed: true, observationComplete: true, minimumDurationMet: true, cleanupConfirmed: true });
  expect(f.diagnostics.snapshot()).toMatchObject({ pageErrors: 2, hydrationErrors: 1 });
  expect(f.events).toEqual([expect.objectContaining({ kind: "javascript_error", name: "uncaught page JavaScript error", pageErrors: 1 })]);
  expect(f.diagnostics.snapshot().checks.every(check => check.passed)).toBe(true);
  expect(JSON.stringify({ events: f.events, snapshot: f.diagnostics.snapshot() })).not.toMatch(/synthetic-private-marker|private\.invalid|token=/);
  expect(f.navigations).toEqual(["/", "/login", "/docs"]);
  expect(o.closes()).toBe(1);
});

test("a later closed page preserves the original failed check and does not claim a full observation", async ({ page }) => {
  const f = await fixture(page, "<main>Synthetic missing links</main>");
  const o = observation(page, f.diagnostics);
  const outcome = await observePaidSession({ ...o.options, wait: async ms => {
    expect(f.events[0]).toMatchObject({ kind: "check_failed", name: "preflight-matched pair of Sign In links" });
    await o.options.wait(ms);
    await page.close();
  } });
  expect(outcome).toMatchObject({ checksPassed: false, observationComplete: false, minimumDurationMet: false, cleanupConfirmed: true });
  expect(f.events.map(event => event.kind)).toEqual(["check_failed", "observation_interrupted"]);
  expect(f.events[1]).toMatchObject({ name: "continuous browser observation", stage: "observation" });
  expect(f.diagnostics.snapshot().failures[0]).toMatchObject({ name: "preflight-matched pair of Sign In links" });
  expect(f.navigations).toEqual(["/"]);
  expect(o.closes()).toBe(1);
});

test("a non-200 response fails its transport check before claiming successful rendering", async ({ page }) => {
  const f = await fixture(page, home, 503);
  const o = observation(page, f.diagnostics);
  const outcome = await observePaidSession(o.options);
  expect(outcome).toMatchObject({ checksPassed: false, observationComplete: true, cleanupConfirmed: true });
  expect(f.diagnostics.snapshot().checks).toEqual([{ name: "homepage HTTP 200", stage: "homepage HTTP response", kind: "http_response", passed: false }]);
  expect(f.events[0]).toMatchObject({ name: "homepage HTTP 200", stage: "homepage HTTP response" });
  expect(f.navigations).toEqual(["/"]);
});

test("successful synthetic public navigation has no diagnostic failure", async ({ page }) => {
  const f = await fixture(page, home);
  const o = observation(page, f.diagnostics);
  const outcome = await observePaidSession(o.options);
  expect(outcome).toMatchObject({ checksPassed: true, observationComplete: true, minimumDurationMet: true, cleanupConfirmed: true });
  expect(f.diagnostics.snapshot().checks).toHaveLength(9);
  expect(f.diagnostics.snapshot()).toMatchObject({ failures: [], pageErrors: 0, hydrationErrors: 0 });
  expect(f.navigations).toEqual(["/", "/login", "/docs"]);
  expect(o.closes()).toBe(1);
});
