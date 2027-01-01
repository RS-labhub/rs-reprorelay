import { errors, type Page } from "playwright";
import { publicOrigin } from "../../src/lib/domain/plan";
import { requestAllowed } from "../../src/lib/integrations/network-policy";

export const RELOAD_BUDGET_MS = 15_000;
export type ObservationWindow = { now: () => number; deadlineAt: number; signal?: AbortSignal };
type InitialFailure = { check: "homepage main visible"; stage: "public homepage"; code: "content_timeout" | "check_failed" | "interrupted" | "target_changed" };
type ReloadOutcome = "not_needed" | "disabled" | "insufficient_budget" | "evidence_unavailable" | "ineligible_failure" | "interrupted" | "target_changed" | "reload_failed" | "recovered";
export type ReloadReceipt = {
  policy: "homepage-content-timeout-once-v1";
  approved: boolean;
  maximumReloads: 0 | 1;
  attempts: number;
  initialFailure: InitialFailure | null;
  outcome: ReloadOutcome;
  reloadHttpStatus: number | null;
  blockedRequests: number;
};

/** Public diagnostic only, never a retry policy for immutable stored plans or worker actions. */
export function createHomepageDiagnostic(options: {
  origin: string;
  reloadApproved?: boolean;
  mode?: "cloud" | "local-fixture";
  contentTimeoutMs?: number;
  onInitialFailure: (failure: InitialFailure) => Promise<void>;
}) {
  let origin: string;
  if (options.mode === "local-fixture") {
    const fixture = new URL(options.origin);
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(options.origin) || Number(fixture.port) < 1024 || fixture.origin !== options.origin) throw new Error("INVALID_LOCAL_FIXTURE_ORIGIN");
    origin = fixture.origin;
  } else origin = publicOrigin(options.origin);
  const approved = options.reloadApproved === true;
  const contentTimeoutMs = options.contentTimeoutMs ?? 20_000;
  if (!Number.isInteger(contentTimeoutMs) || contentTimeoutMs < 1 || contentTimeoutMs > 20_000) throw new Error("INVALID_CONTENT_TIMEOUT");
  const target = `${origin}/`;
  const receipt: ReloadReceipt = {
    policy: "homepage-content-timeout-once-v1", approved,
    maximumReloads: approved ? 1 : 0, attempts: 0,
    initialFailure: null, outcome: "not_needed", reloadHttpStatus: null, blockedRequests: 0,
  };
  let inspected = false;

  return {
    receipt,
    async inspect(page: Page, window: ObservationWindow): Promise<boolean> {
      if (inspected) throw new Error("DIAGNOSTIC_ALREADY_INSPECTED");
      inspected = true;
      const remaining = () => Math.floor(window.deadlineAt - window.now());
      let code: InitialFailure["code"];
      try {
        window.signal?.throwIfAborted();
        if (page.isClosed()) throw new Error("BROWSER_UNAVAILABLE");
        if (page.url() !== target) code = "target_changed";
        else {
          if (remaining() <= 0) { receipt.outcome = "insufficient_budget"; return false; }
          await page.getByRole("main").waitFor({ state: "visible", timeout: Math.min(contentTimeoutMs, remaining()), signal: window.signal });
          window.signal?.throwIfAborted();
          if (page.url() === target && !page.isClosed() && remaining() > 0) return true;
          code = "target_changed";
        }
      } catch (error) {
        code = window.signal?.aborted ? "interrupted" : error instanceof errors.TimeoutError ? "content_timeout" : "check_failed";
      }
      receipt.initialFailure = { check: "homepage main visible", stage: "public homepage", code };
      // Preserve the first observation before a reload can change the page or recording.
      try { await options.onInitialFailure({ ...receipt.initialFailure }); }
      catch { receipt.outcome = "evidence_unavailable"; return false; }
      if (window.signal?.aborted || page.isClosed()) { receipt.outcome = "interrupted"; return false; }
      if (page.url() !== target || code === "target_changed") { receipt.outcome = "target_changed"; return false; }
      if (code !== "content_timeout") { receipt.outcome = "ineligible_failure"; return false; }
      if (!approved) { receipt.outcome = "disabled"; return false; }
      if (remaining() < RELOAD_BUDGET_MS) { receipt.outcome = "insufficient_budget"; return false; }

      const deadline = Math.min(window.deadlineAt, window.now() + RELOAD_BUDGET_MS);
      const signal = AbortSignal.any([AbortSignal.timeout(RELOAD_BUDGET_MS), ...(window.signal ? [window.signal] : [])]);
      const reloadRemaining = () => Math.floor(deadline - window.now());
      let navigationConsumed = false;
      receipt.outcome = "reload_failed";
      try {
        // Retain this guard during observation so scripts cannot trigger another document navigation.
        await page.route("**/*", async route => {
          const request = route.request();
          const deny = () => { receipt.blockedRequests++; return route.abort("blockedbyclient").catch(() => {}); };
          if (signal.aborted || reloadRemaining() <= 0 || !requestAllowed(request.url(), request.method(), origin)) return deny();
          const document = request.isNavigationRequest();
          if (document) {
            if (request.frame() !== page.mainFrame() || navigationConsumed || request.url() !== target || request.method() !== "GET") return deny();
            navigationConsumed = true;
          }
          try {
            // Playwright routes see only the first redirect URL; forbid redirects at the fetch boundary.
            const response = await route.fetch({ maxRedirects: 0, maxRetries: 0, timeout: reloadRemaining(), signal });
            try {
              if (document) receipt.reloadHttpStatus = response.status();
              if (response.status() < 200 || response.status() >= 300 || document && response.status() !== 200 || response.url() !== request.url() || signal.aborted || reloadRemaining() <= 0) return await deny();
              await route.fulfill({ response });
            } finally { await response.dispose(); }
          } catch { await deny(); }
        });
        signal.throwIfAborted();
        if (page.url() !== target) { receipt.outcome = "target_changed"; return false; }
        if (reloadRemaining() <= 0) return false;
        receipt.attempts = 1;
        const response = await page.reload({ waitUntil: "domcontentloaded", timeout: reloadRemaining(), signal });
        receipt.reloadHttpStatus = response?.status() ?? receipt.reloadHttpStatus;
        signal.throwIfAborted();
        if (page.url() !== target) { receipt.outcome = "target_changed"; return false; }
        if (receipt.reloadHttpStatus !== 200 || reloadRemaining() <= 0) return false;
        await page.getByRole("main").waitFor({ state: "visible", timeout: Math.min(contentTimeoutMs, reloadRemaining()), signal });
        signal.throwIfAborted();
        receipt.outcome = page.url() !== target ? "target_changed" : reloadRemaining() > 0 ? "recovered" : "reload_failed";
      } catch { receipt.outcome = window.signal?.aborted || page.isClosed() ? "interrupted" : "reload_failed"; }
      // Recovery never erases the initial failure or permits later browser actions.
      return false;
    },
  };
}
