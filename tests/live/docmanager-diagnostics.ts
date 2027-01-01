import { performance } from "node:perf_hooks";
import type { Page } from "playwright";
import type { ObservationFailure } from "./paid-session-lifecycle";

const checks = {
  browser_setup: { name: "isolated browser ready", stage: "browser connection", kind: "execution" },
  homepage_http: { name: "homepage HTTP 200", stage: "homepage HTTP response", kind: "http_response" },
  homepage_main: { name: "homepage main visible", stage: "homepage client rendering", kind: "client_render" },
  homepage_origin: { name: "homepage exact origin", stage: "homepage navigation", kind: "navigation" },
  signin_links: { name: "preflight-matched pair of Sign In links", stage: "public Sign In navigation", kind: "client_render" },
  signin_href: { name: "first Sign In href is login", stage: "public Sign In navigation", kind: "navigation" },
  signin_navigation: { name: "Sign In reaches same-origin login", stage: "public Sign In navigation", kind: "navigation" },
  login_heading: { name: "login Welcome back heading", stage: "login client rendering", kind: "client_render" },
  docs_http: { name: "docs HTTP 200", stage: "documentation HTTP response", kind: "http_response" },
  docs_heading: { name: "docs Overview heading", stage: "documentation client rendering", kind: "client_render" },
} as const;

type Check = typeof checks[keyof typeof checks] & { passed: boolean };
export type DiagnosticEvent = {
  kind: "check_failed" | "javascript_error" | "observation_interrupted" | "cleanup_failed";
  name: string;
  stage: string;
  elapsedMs: number;
  pageErrors: number;
  hydrationErrors: number;
};

/** Accept fixed local identifiers and counts only, never error messages, URLs or page text. */
export class SessionDiagnostics {
  private readonly startedAt: number;
  private readonly results: Check[] = [];
  private readonly failures: DiagnosticEvent[] = [];
  private currentStage = "browser connection";
  private pageErrors = 0;
  private hydrationErrors = 0;

  constructor(private readonly onDiagnostic: (event: DiagnosticEvent) => void, private readonly now: () => number = () => performance.now()) {
    this.startedAt = now();
  }

  private report(kind: DiagnosticEvent["kind"], name: string, stage = this.currentStage): void {
    const event = { kind, name, stage, elapsedMs: Math.max(0, Math.floor(this.now() - this.startedAt)), pageErrors: this.pageErrors, hydrationErrors: this.hydrationErrors };
    this.failures.push(event);
    try { this.onDiagnostic({ ...event }); }
    catch { /* Reporting cannot interrupt the requested observation or cleanup. */ }
  }

  async check(id: keyof typeof checks, work: () => Promise<boolean>): Promise<void> {
    if (!Object.hasOwn(checks, id)) throw new Error("INVALID_DIAGNOSTIC_CHECK");
    const definition = checks[id];
    this.currentStage = definition.stage;
    let passed = false;
    try { passed = await work() === true; }
    catch { /* The fixed name/stage reports rejected checks without retaining their payloads. */ }
    this.results.push({ ...definition, passed });
    if (!passed) {
      this.report("check_failed", definition.name);
      throw new Error("DIAGNOSTIC_CHECK_FAILED");
    }
  }

  pageError(hydration = false): void {
    this.pageErrors++;
    if (hydration) this.hydrationErrors++;
    // Emit the first error immediately; retain only counts for repeated untrusted events.
    if (this.pageErrors === 1) this.report("javascript_error", "uncaught page JavaScript error");
  }

  observing(): void {
    this.currentStage = "observation";
  }

  reportLifecycleFailure(failure: ObservationFailure): void {
    if (failure.stage === "checks") {
      if (!this.results.some(check => !check.passed)) this.report("check_failed", "diagnostic checks completed", "diagnostic checks");
    } else if (failure.stage === "observation") {
      this.report("observation_interrupted", failure.reason === "cancelled" ? "requested observation not cancelled" : "continuous browser observation", "observation");
    } else {
      this.report("cleanup_failed", "session cleanup confirmed", "cleanup");
    }
  }

  snapshot() {
    return { checks: this.results.map(check => ({ ...check })), failures: this.failures.map(event => ({ ...event })), pageErrors: this.pageErrors, hydrationErrors: this.hydrationErrors };
  }
}

export function watchDiagnosticPageErrors(page: Page, diagnostics: SessionDiagnostics): void {
  page.on("pageerror", error => { diagnostics.pageError(/Minified React error #418/.test(error.message)); });
}

/** Shared with local synthetic browser regressions; this module creates no browser or paid session. */
export async function checkDocManagerPage(page: Page, origin: string, diagnostics: SessionDiagnostics, inspectHomepage?: () => Promise<void>): Promise<void> {
  await diagnostics.check("homepage_http", async () => (await page.goto(origin, { waitUntil: "domcontentloaded" }))?.status() === 200);
  if (inspectHomepage) await inspectHomepage();
  else await diagnostics.check("homepage_main", async () => { await page.getByRole("main").waitFor({ state: "visible", timeout: 20_000 }); return true; });
  await diagnostics.check("homepage_origin", async () => new URL(page.url()).origin === origin);
  const links = page.getByRole("main").getByRole("link", { name: "Sign In", exact: true });
  await diagnostics.check("signin_links", async () => await links.count() === 2);
  await diagnostics.check("signin_href", async () => await links.nth(0).getAttribute("href") === "/login");
  await diagnostics.check("signin_navigation", async () => {
    await links.nth(0).click();
    await page.waitForURL(url => url.origin === origin && url.pathname === "/login");
    return true;
  });
  await diagnostics.check("login_heading", async () => {
    const heading = page.getByRole("heading", { name: "Welcome back", exact: true });
    await heading.waitFor({ state: "visible" });
    return (await heading.innerText()).trim() === "Welcome back";
  });
  await diagnostics.check("docs_http", async () => (await page.goto(`${origin}/docs`, { waitUntil: "domcontentloaded" }))?.status() === 200);
  await diagnostics.check("docs_heading", async () => {
    const heading = page.getByRole("heading", { name: "Overview", exact: true });
    await heading.waitFor({ state: "visible" });
    return (await heading.innerText()).trim() === "Overview";
  });
}
