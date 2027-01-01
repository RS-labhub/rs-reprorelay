import { describe, expect, it, vi } from "vitest";
import { SessionDiagnostics, type DiagnosticEvent } from "../live/docmanager-diagnostics";
import { observePaidSession } from "../live/paid-session-lifecycle";

describe("sanitized immediate diagnostic failures", () => {
  it("reports a named rendering timeout before holding the remaining observation window", async () => {
    let elapsed = 0;
    const events: DiagnosticEvent[] = [];
    const diagnostics = new SessionDiagnostics(event => events.push(event), () => elapsed);
    const wait = vi.fn(async (ms: number) => {
      expect(events[0]).toMatchObject({ kind: "check_failed", name: "homepage main visible", stage: "homepage client rendering", elapsedMs: 20000 });
      elapsed += ms;
    });
    const check = vi.fn(async () => {
      await diagnostics.check("homepage_http", async () => true);
      await diagnostics.check("homepage_main", async () => { elapsed = 20000; throw new Error("synthetic private payload https://private.invalid/?token=secret"); });
    });
    const close = vi.fn(async () => {});
    const outcome = await observePaidSession({ check, heartbeat: async () => {}, close, now: () => elapsed, wait, onFailure: failure => diagnostics.reportLifecycleFailure(failure) });
    expect(outcome).toMatchObject({ checksPassed: false, observationComplete: true, minimumDurationMet: true, durationMs: 65000, cleanupConfirmed: true });
    expect(diagnostics.snapshot().checks).toEqual([
      { name: "homepage HTTP 200", stage: "homepage HTTP response", kind: "http_response", passed: true },
      { name: "homepage main visible", stage: "homepage client rendering", kind: "client_render", passed: false },
    ]);
    expect(diagnostics.snapshot().failures).toHaveLength(1);
    expect(JSON.stringify({ events, snapshot: diagnostics.snapshot(), outcome })).not.toMatch(/private\.invalid|token=|secret|synthetic private/);
    expect(check).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(wait).toHaveBeenCalled();
  });

  it("counts all JavaScript errors, reports the first immediately and bounds repeated output", () => {
    const events: DiagnosticEvent[] = [];
    const diagnostics = new SessionDiagnostics(event => events.push(event));
    diagnostics.pageError(true);
    expect(events).toEqual([expect.objectContaining({ kind: "javascript_error", name: "uncaught page JavaScript error", pageErrors: 1, hydrationErrors: 1 })]);
    for (let i = 0; i < 100; i++) diagnostics.pageError();
    expect(events).toHaveLength(1);
    expect(diagnostics.snapshot()).toMatchObject({ pageErrors: 101, hydrationErrors: 1 });
  });

  it("keeps the first failed check when observation and cleanup later fail", async () => {
    const events: DiagnosticEvent[] = [];
    const diagnostics = new SessionDiagnostics(event => events.push(event));
    const outcome = await observePaidSession({
      check: () => diagnostics.check("homepage_main", async () => false),
      heartbeat: async () => { throw new Error("private transport details"); },
      close: async () => { throw new Error("private cleanup details"); },
      onFailure: failure => diagnostics.reportLifecycleFailure(failure),
    });
    expect(outcome).toMatchObject({ checksPassed: false, observationComplete: false, minimumDurationMet: false, cleanupConfirmed: false });
    expect(events.map(event => event.kind)).toEqual(["check_failed", "observation_interrupted", "cleanup_failed"]);
    expect(diagnostics.snapshot().failures[0]).toMatchObject({ name: "homepage main visible", stage: "homepage client rendering" });
    expect(JSON.stringify(diagnostics.snapshot())).not.toContain("private");
  });

  it("does not let a failed diagnostic sink discard evidence or skip observation and cleanup", async () => {
    let elapsed = 0;
    const diagnostics = new SessionDiagnostics(() => { throw new Error("unavailable sink"); });
    const outcome = await observePaidSession({
      check: () => diagnostics.check("homepage_main", async () => false),
      heartbeat: async () => {}, close: async () => {}, now: () => elapsed,
      wait: async ms => { elapsed += ms; }, onFailure: failure => diagnostics.reportLifecycleFailure(failure),
    });
    expect(outcome).toMatchObject({ checksPassed: false, minimumDurationMet: true, cleanupConfirmed: true });
    expect(diagnostics.snapshot().failures).toHaveLength(1);
  });

  it("records connection failures and cancellation without accepting raw error data", async () => {
    const diagnostics = new SessionDiagnostics(() => {});
    const controller = new AbortController();
    const outcome = await observePaidSession({
      check: async () => { controller.abort("private cancellation reason"); throw new Error("private connection payload"); },
      heartbeat: async () => {}, close: async () => {}, signal: controller.signal,
      onFailure: failure => diagnostics.reportLifecycleFailure(failure),
    });
    expect(outcome).toMatchObject({ observationComplete: false, minimumDurationMet: false, cleanupConfirmed: true });
    expect(diagnostics.snapshot().failures.map(event => event.kind)).toEqual(["check_failed", "observation_interrupted"]);
    expect(diagnostics.snapshot().failures[1]).toMatchObject({ name: "requested observation not cancelled", stage: "observation" });
    expect(JSON.stringify(diagnostics.snapshot())).not.toContain("private");
  });

  it("rejects unknown runtime check names before executing or logging untrusted input", async () => {
    const sink = vi.fn();
    const diagnostics = new SessionDiagnostics(sink);
    const work = vi.fn(async () => true);
    for (const name of ["private-token", "__proto__", "constructor"]) {
      await expect(diagnostics.check(name as "homepage_main", work)).rejects.toThrow("INVALID_DIAGNOSTIC_CHECK");
    }
    expect(work).not.toHaveBeenCalled();
    expect(sink).not.toHaveBeenCalled();
  });

  it("returns detached snapshots that cannot overwrite retained observations", async () => {
    const diagnostics = new SessionDiagnostics(() => {});
    await expect(diagnostics.check("homepage_main", async () => false)).rejects.toThrow("DIAGNOSTIC_CHECK_FAILED");
    const snapshot = diagnostics.snapshot();
    snapshot.checks[0].passed = true;
    snapshot.failures[0].name = "overwritten";
    expect(diagnostics.snapshot().checks[0].passed).toBe(false);
    expect(diagnostics.snapshot().failures[0].name).toBe("homepage main visible");
  });
});
