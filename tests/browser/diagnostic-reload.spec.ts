import { expect, test as base, type Page } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createHomepageDiagnostic } from "../live/diagnostic-reload";
import { checkDocManagerPage, SessionDiagnostics, watchDiagnosticPageErrors } from "../live/docmanager-diagnostics";
import { observePaidSession } from "../live/paid-session-lifecycle";

const test = base.extend<{ origin: string }>({
  origin: async ({}, provide) => {
    const server = createServer((request, response) => {
      const scenario = request.headers["x-reprorelay-reload-fixture"];
      if (scenario === "subresource-redirect" && request.url === "/image") {
        response.writeHead(302, { Location: "/unexpected" }).end(); return;
      }
      if (scenario === "redirect-origin" || scenario === "redirect-path") {
        response.writeHead(302, { Location: scenario === "redirect-origin" ? "http://localhost:1/denied" : "/denied" }).end(); return;
      }
      if (scenario === "http-error") { response.writeHead(503).end("Synthetic unavailable page"); return; }
      const script = scenario === "script-reload" ? "location.reload()" : scenario === "script-write" ? "fetch('/', {method:'POST'}).catch(()=>{})" : "";
      const body = scenario === "missing-main" ? "<h1>Synthetic persistent failure</h1>" : `<main>Synthetic recovered homepage<button>Never clicked</button></main><script>${script}</script>${scenario === "subresource-redirect" ? '<img src="/image" alt="Synthetic resource">' : ""}`;
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(body);
    });
    await new Promise<void>(resolve => { server.listen(0, "127.0.0.1", resolve); });
    try { await provide(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); }
    finally { server.closeAllConnections(); await new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); }); }
  },
});

async function fixture(page: Page, origin: string, scenario = "recover", approved = true) {
  const requests: Array<{ method: string; url: string }> = [];
  page.on("request", request => requests.push({ method: request.method(), url: request.url() }));
  await page.context().setExtraHTTPHeaders({ "x-reprorelay-reload-fixture": scenario });
  await page.route(`${origin}/`, route => route.fulfill({ contentType: "text/html", body: "<h1>Synthetic initial rendering failure</h1>" }), { times: 1 });
  const failures: unknown[] = [];
  const diagnostics = new SessionDiagnostics(() => {});
  const diagnostic = createHomepageDiagnostic({
    origin, mode: "local-fixture", reloadApproved: approved, contentTimeoutMs: 250,
    onInitialFailure: async failure => {
      failures.push({ ...failure });
      await diagnostics.check("homepage_main", async () => false).catch(() => {});
      expect(await page.getByRole("heading").innerText()).toBe("Synthetic initial rendering failure");
      expect(requests.filter(request => request.url === `${origin}/`)).toHaveLength(1);
    },
  });
  return { diagnostic, diagnostics, requests, failures, window: { now: () => performance.now(), deadlineAt: performance.now() + 65_000 } };
}

test("an unapproved homepage reload stays disabled after a real content timeout", async ({ page, origin }) => {
  const f = await fixture(page, origin, "recover", false);
  await page.goto(origin);
  expect(await f.diagnostic.inspect(page, f.window)).toBe(false);
  expect(f.diagnostic.receipt).toMatchObject({ attempts: 0, outcome: "disabled", initialFailure: { code: "content_timeout" } });
  expect(f.requests).toHaveLength(1);
  expect(await page.getByRole("heading").innerText()).toBe("Synthetic initial rendering failure");
});

test("one real reload can recover rendering while the original failed check remains", async ({ page, origin }) => {
  const f = await fixture(page, origin);
  const diagnostics = f.diagnostics;
  let elapsed = 0;
  let closes = 0;
  const outcome = await observePaidSession({
    now: () => elapsed, wait: async ms => { elapsed += ms; },
    heartbeat: async () => { await page.title(); }, close: async () => { closes++; },
    check: window => checkDocManagerPage(page, origin, diagnostics, async () => {
      const passed = await f.diagnostic.inspect(page, window);
      if (f.diagnostic.receipt.initialFailure) throw new Error("DIAGNOSTIC_CHECK_FAILED");
      await diagnostics.check("homepage_main", async () => passed);
    }),
  });
  expect(outcome).toMatchObject({ checksPassed: false, observationComplete: true, durationMs: 65_000, cleanupConfirmed: true });
  expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "recovered", initialFailure: { code: "content_timeout" }, reloadHttpStatus: 200 });
  expect(f.failures).toHaveLength(1);
  expect(diagnostics.snapshot().checks).toEqual([
    expect.objectContaining({ name: "homepage HTTP 200", passed: true }),
    expect.objectContaining({ name: "homepage main visible", passed: false }),
  ]);
  expect(f.requests.filter(request => request.url === `${origin}/`)).toHaveLength(2);
  expect(f.requests.some(request => /\/login|\/docs/.test(request.url))).toBe(false);
  expect(closes).toBe(1);
  await expect(page.getByRole("main")).toBeVisible();
});

for (const scenario of ["missing-main", "http-error", "redirect-origin", "redirect-path"]) {
  test(`${scenario} consumes at most one reload without following a redirect or replaying actions`, async ({ page, origin }) => {
    const f = await fixture(page, origin, scenario);
    await page.goto(origin);
    expect(await f.diagnostic.inspect(page, f.window)).toBe(false);
    expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "reload_failed", initialFailure: { code: "content_timeout" } });
    expect(f.diagnostic.receipt.reloadHttpStatus).toBe(scenario.startsWith("redirect") ? 302 : scenario === "http-error" ? 503 : 200);
    expect(f.requests.every(request => request.url === `${origin}/`)).toBe(true);
    expect(f.requests).toHaveLength(2);
  });
}

test("a recovered page cannot use its script to perform a second document reload", async ({ page, origin }) => {
  const f = await fixture(page, origin, "script-reload");
  await page.goto(origin);
  await f.diagnostic.inspect(page, f.window);
  expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, initialFailure: { code: "content_timeout" } });
  expect(f.diagnostic.receipt.blockedRequests).toBeGreaterThan(0);
  expect(f.requests.filter(request => request.url === `${origin}/`)).toHaveLength(3);
  await expect(f.diagnostic.inspect(page, f.window)).rejects.toThrow("DIAGNOSTIC_ALREADY_INSPECTED");
});

test("reload retains the read-only network policy against a page-script write", async ({ page, origin }) => {
  const f = await fixture(page, origin, "script-write");
  await page.goto(origin);
  await f.diagnostic.inspect(page, f.window);
  expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "recovered" });
  expect(f.diagnostic.receipt.blockedRequests).toBeGreaterThan(0);
  expect(f.requests.filter(request => request.method === "POST")).toHaveLength(1);
});

test("reload also blocks redirects from same-origin subresources", async ({ page, origin }) => {
  const f = await fixture(page, origin, "subresource-redirect");
  await page.goto(origin);
  await f.diagnostic.inspect(page, f.window);
  await expect.poll(() => f.diagnostic.receipt.blockedRequests).toBeGreaterThan(0);
  expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "recovered", reloadHttpStatus: 200 });
  expect(f.requests.some(request => request.url.endsWith("/unexpected"))).toBe(false);
});

test("cancellation after preserving the first failure skips reload", async ({ page, origin }) => {
  const controller = new AbortController();
  await page.route("**/*", route => route.fulfill({ body: "<h1>Synthetic failure</h1>", contentType: "text/html" }));
  await page.goto(origin);
  const diagnostic = createHomepageDiagnostic({ origin, mode: "local-fixture", reloadApproved: true, contentTimeoutMs: 250, onInitialFailure: async () => { controller.abort(); } });
  expect(await diagnostic.inspect(page, { now: () => performance.now(), deadlineAt: performance.now() + 65_000, signal: controller.signal })).toBe(false);
  expect(diagnostic.receipt).toMatchObject({ attempts: 0, outcome: "interrupted", initialFailure: { code: "content_timeout" } });
});

test("JavaScript errors with rendered content do not qualify for reload", async ({ page, origin }) => {
  await page.route("**/*", route => route.fulfill({ body: "<main>Synthetic rendered page</main><script>throw new Error('synthetic-private-payload')</script>", contentType: "text/html" }));
  const diagnostics = new SessionDiagnostics(() => {});
  watchDiagnosticPageErrors(page, diagnostics);
  const diagnostic = createHomepageDiagnostic({ origin, mode: "local-fixture", reloadApproved: true, contentTimeoutMs: 250, onInitialFailure: async () => {} });
  await page.goto(origin);
  expect(await diagnostic.inspect(page, { now: () => performance.now(), deadlineAt: performance.now() + 65_000 })).toBe(true);
  expect(diagnostic.receipt).toMatchObject({ attempts: 0, outcome: "not_needed" });
  expect(diagnostics.snapshot().pageErrors).toBe(1);
  expect(JSON.stringify(diagnostics.snapshot())).not.toContain("synthetic-private-payload");
});
