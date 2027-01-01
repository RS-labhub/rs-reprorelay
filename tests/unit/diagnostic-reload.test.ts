import { errors, type Page } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { createHomepageDiagnostic, RELOAD_BUDGET_MS } from "../live/diagnostic-reload";
import { observePaidSession } from "../live/paid-session-lifecycle";

const origin = "https://fixture.reprorelay.dev";

function fixture(approved = true) {
  let elapsed = 0;
  let url = `${origin}/`;
  const controller = new AbortController();
  const waitFor = vi.fn().mockRejectedValue(new errors.TimeoutError("synthetic private error payload"));
  const reload = vi.fn(async (): Promise<{ status: () => number } | null> => ({ status: () => 200 }));
  const route = vi.fn(async () => {});
  const page = { url: () => url, isClosed: () => false, getByRole: () => ({ waitFor }), reload, route } as unknown as Page;
  const onInitialFailure = vi.fn(async () => {});
  const diagnostic = createHomepageDiagnostic({ origin, reloadApproved: approved, onInitialFailure });
  const window = { now: () => elapsed, deadlineAt: 65_000, signal: controller.signal };
  return { diagnostic, window, page, waitFor, reload, route, controller, onInitialFailure, advance: (ms: number) => { elapsed += ms; }, setUrl: (value: string) => { url = value; } };
}

describe("explicit single homepage diagnostic reload", () => {
  it("requires explicit boolean approval and a public target outside the fixed local fixture", () => {
    const options = { origin, onInitialFailure: async () => {} };
    expect(createHomepageDiagnostic(options).receipt).toMatchObject({ approved: false, maximumReloads: 0 });
    expect(createHomepageDiagnostic({ ...options, reloadApproved: "true" as never }).receipt.approved).toBe(false);
    for (const invalid of ["http://127.0.0.1:3100", "https://localhost", "https://user:password@fixture.reprorelay.dev", `${origin}/login`]) {
      expect(() => createHomepageDiagnostic({ ...options, origin: invalid })).toThrow();
    }
    for (const invalid of ["http://localhost:3199", "http://127.0.0.1:80", "http://127.0.0.1:3199/path", "https://fixture.reprorelay.dev"]) {
      expect(() => createHomepageDiagnostic({ ...options, mode: "local-fixture", origin: invalid })).toThrow();
    }
    for (const contentTimeoutMs of [0, -1, 20_001, Number.NaN]) {
      expect(() => createHomepageDiagnostic({ ...options, contentTimeoutMs })).toThrow("INVALID_CONTENT_TIMEOUT");
    }
  });

  it("defaults to no reload and preserves a sanitized initial timeout", async () => {
    const f = fixture(false);
    expect(await f.diagnostic.inspect(f.page, f.window)).toBe(false);
    expect(f.diagnostic.receipt).toMatchObject({ approved: false, maximumReloads: 0, attempts: 0, outcome: "disabled", initialFailure: { check: "homepage main visible", stage: "public homepage", code: "content_timeout" } });
    expect(f.reload).not.toHaveBeenCalled();
    expect(JSON.stringify(f.diagnostic.receipt)).not.toContain("private error payload");
  });

  it("does not reload a rendered homepage", async () => {
    const f = fixture();
    f.waitFor.mockResolvedValue(undefined);
    expect(await f.diagnostic.inspect(f.page, f.window)).toBe(true);
    expect(f.diagnostic.receipt).toMatchObject({ attempts: 0, outcome: "not_needed", initialFailure: null });
    expect(f.onInitialFailure).not.toHaveBeenCalled();
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("persists initial failure before one reload, keeps failure after recovery and cannot run twice", async () => {
    const f = fixture();
    f.waitFor.mockRejectedValueOnce(new errors.TimeoutError("private")).mockResolvedValue(undefined);
    f.reload.mockImplementation(async () => {
      expect(f.onInitialFailure).toHaveBeenCalledTimes(1);
      expect(f.diagnostic.receipt.initialFailure?.code).toBe("content_timeout");
      f.advance(10_000);
      return { status: () => 200 };
    });
    expect(await f.diagnostic.inspect(f.page, f.window)).toBe(false);
    expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "recovered", reloadHttpStatus: 200, initialFailure: { code: "content_timeout" } });
    expect(f.reload).toHaveBeenCalledWith(expect.objectContaining({ timeout: RELOAD_BUDGET_MS, waitUntil: "domcontentloaded", signal: expect.any(AbortSignal) }));
    expect(f.waitFor.mock.calls[1][0].timeout).toBe(5000);
    await expect(f.diagnostic.inspect(f.page, f.window)).rejects.toThrow("DIAGNOSTIC_ALREADY_INSPECTED");
    expect(f.reload).toHaveBeenCalledTimes(1);
  });

  it.each(["https://other.reprorelay.dev/", `${origin}/login`, `${origin}/?private=value`, `${origin}/#changed`, "about:blank"])("refuses changed initial target %s", async url => {
    const f = fixture();
    f.setUrl(url);
    expect(await f.diagnostic.inspect(f.page, f.window)).toBe(false);
    expect(f.diagnostic.receipt.outcome).toBe("target_changed");
    expect(f.waitFor).not.toHaveBeenCalled();
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("rechecks target after the failed wait", async () => {
    const f = fixture();
    f.waitFor.mockImplementation(async () => { f.setUrl(`${origin}/login`); throw new errors.TimeoutError("private"); });
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt.outcome).toBe("target_changed");
    expect(f.reload).not.toHaveBeenCalled();
  });

  it.each([14_999, 0, -1])("skips reload with only %i milliseconds remaining", async remaining => {
    const f = fixture();
    f.advance(65_000 - remaining);
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt.outcome).toBe("insufficient_budget");
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("counts failure-evidence persistence against the original budget", async () => {
    const f = fixture();
    f.onInitialFailure.mockImplementation(async () => { f.advance(51_000); });
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt.outcome).toBe("insufficient_budget");
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("refuses reload if initial evidence cannot be preserved", async () => {
    const f = fixture();
    f.onInitialFailure.mockRejectedValue(new Error("private file error"));
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt.outcome).toBe("evidence_unavailable");
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("does not reload arbitrary errors or page disconnection", async () => {
    const f = fixture();
    f.waitFor.mockRejectedValue(new Error("private browser error"));
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt).toMatchObject({ attempts: 0, outcome: "ineligible_failure", initialFailure: { code: "check_failed" } });
    expect(f.reload).not.toHaveBeenCalled();
  });

  it("honors cancellation before and after the original timeout", async () => {
    for (const before of [true, false]) {
      const f = fixture();
      if (before) f.controller.abort();
      else f.onInitialFailure.mockImplementation(async () => { f.controller.abort(); });
      await f.diagnostic.inspect(f.page, f.window);
      expect(f.diagnostic.receipt.outcome).toBe("interrupted");
      expect(f.reload).not.toHaveBeenCalled();
    }
  });

  it("never retries a failed reload", async () => {
    const f = fixture();
    f.reload.mockRejectedValue(new errors.TimeoutError("private reload payload"));
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "reload_failed", initialFailure: { code: "content_timeout" } });
    expect(f.reload).toHaveBeenCalledTimes(1);
    expect(f.waitFor).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight reload without retry or a successful recovery claim", async () => {
    const f = fixture();
    f.reload.mockImplementation(async () => { f.controller.abort(); throw new Error("private transport cancellation"); });
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "interrupted", initialFailure: { code: "content_timeout" } });
    expect(f.reload).toHaveBeenCalledTimes(1);
  });

  it.each([null, 302, 500])("keeps HTTP %s distinct from recovered rendering", async status => {
    const f = fixture();
    f.reload.mockResolvedValue(status === null ? null : { status: () => status });
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt).toMatchObject({ attempts: 1, outcome: "reload_failed", reloadHttpStatus: status });
    expect(f.waitFor).toHaveBeenCalledTimes(1);
  });

  it("never reports recovery after target drift during reload", async () => {
    const f = fixture();
    f.reload.mockImplementation(async () => { f.setUrl("https://other.reprorelay.dev/"); return { status: () => 200 }; });
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt.outcome).toBe("target_changed");
    expect(f.waitFor).toHaveBeenCalledTimes(1);
  });

  it("uses one shared deadline for reload and the second visibility check", async () => {
    const f = fixture();
    f.reload.mockImplementation(async () => { f.advance(RELOAD_BUDGET_MS); return { status: () => 200 }; });
    await f.diagnostic.inspect(f.page, f.window);
    expect(f.diagnostic.receipt.outcome).toBe("reload_failed");
    expect(f.waitFor).toHaveBeenCalledTimes(1);
  });

  it("keeps the initial outcome failed and observation at 65 seconds without replaying checks", async () => {
    const f = fixture();
    f.waitFor.mockRejectedValueOnce(new errors.TimeoutError("private")).mockResolvedValue(undefined);
    const click = vi.fn();
    const close = vi.fn(async () => {});
    const result = await observePaidSession({
      now: f.window.now,
      wait: async ms => { f.advance(ms); },
      heartbeat: async () => {}, close,
      check: async window => {
        f.advance(20_000);
        if (!await f.diagnostic.inspect(f.page, { ...window, signal: f.window.signal })) throw new Error("ASSERTION_FAILED");
        click();
      },
    });
    expect(result).toMatchObject({ checksPassed: false, durationMs: 65_000, minimumDurationMet: true, cleanupConfirmed: true });
    expect(f.diagnostic.receipt.outcome).toBe("recovered");
    expect(f.reload).toHaveBeenCalledTimes(1);
    expect(click).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
