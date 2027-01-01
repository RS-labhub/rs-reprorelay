import { describe, expect, it, vi } from "vitest";
import { observePaidSession } from "../live/paid-session-lifecycle";

function fixture() {
  let elapsed = 0;
  const events: Array<{ kind: string; at: number }> = [];
  return {
    events,
    advance: (ms: number) => { elapsed += ms; },
    options: {
      now: () => elapsed,
      wait: async (ms: number) => { elapsed += ms; },
      heartbeat: vi.fn(async () => { events.push({ kind: "heartbeat", at: elapsed }); }),
      close: vi.fn(async () => { events.push({ kind: "close", at: elapsed }); }),
    },
  };
}

describe("explicit paid-session observation duration", () => {
  it("holds a failed assertion's connected session for 65 seconds before closing once", async () => {
    const f = fixture();
    const check = vi.fn(async () => { f.advance(6200); throw new Error("Synthetic assertion mismatch"); });
    const result = await observePaidSession({ ...f.options, check });
    expect(result).toEqual({ checksPassed: false, observationComplete: true, durationMs: 65000, minimumDurationMet: true, cleanupConfirmed: true });
    expect(f.events.at(-1)).toEqual({ kind: "close", at: 65000 });
    expect(check).toHaveBeenCalledTimes(1);
    expect(f.options.close).toHaveBeenCalledTimes(1);
    expect(f.options.heartbeat).toHaveBeenCalled();
  });

  it("preserves successful checks while meeting the requested duration", async () => {
    const f = fixture();
    const result = await observePaidSession({ ...f.options, minimumMs: 60000, check: async () => { f.advance(15000); } });
    expect(result).toMatchObject({ checksPassed: true, durationMs: 60000, minimumDurationMet: true, cleanupConfirmed: true });
    expect(f.events.at(-1)?.at).toBe(60000);
  });

  it("closes without extra delay when checks already consumed the observation window", async () => {
    const f = fixture();
    const wait = vi.fn(f.options.wait);
    const result = await observePaidSession({ ...f.options, wait, check: async () => { f.advance(70000); } });
    expect(result).toMatchObject({ durationMs: 70000, minimumDurationMet: true, cleanupConfirmed: true });
    expect(wait).not.toHaveBeenCalled();
  });

  it("reports disconnection without replaying checks or claiming an observed minute", async () => {
    const f = fixture();
    const heartbeat = vi.fn(async () => { throw new Error("Synthetic lost transport"); });
    const check = vi.fn(async () => {});
    const result = await observePaidSession({ ...f.options, heartbeat, check });
    expect(result).toMatchObject({ checksPassed: true, observationComplete: false, minimumDurationMet: false, cleanupConfirmed: true });
    expect(heartbeat).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(1);
    expect(f.options.close).toHaveBeenCalledTimes(1);
  });

  it("honors operator cancellation and still attempts cleanup once", async () => {
    const f = fixture();
    const controller = new AbortController();
    const result = await observePaidSession({ ...f.options, signal: controller.signal, check: async () => { controller.abort(); } });
    expect(result).toMatchObject({ observationComplete: false, minimumDurationMet: false, cleanupConfirmed: true });
    expect(f.options.heartbeat).not.toHaveBeenCalled();
    expect(f.options.close).toHaveBeenCalledTimes(1);
  });

  it("keeps a cleanup failure distinct from passing checks and observed duration", async () => {
    const f = fixture();
    const close = vi.fn(async () => { throw new Error("Synthetic cleanup failure"); });
    const result = await observePaidSession({ ...f.options, close, check: async () => {} });
    expect(result).toEqual({ checksPassed: true, observationComplete: true, durationMs: 65000, minimumDurationMet: true, cleanupConfirmed: false });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid observation budget before any browser work", async () => {
    const f = fixture();
    const check = vi.fn(async () => {});
    await expect(observePaidSession({ ...f.options, check, minimumMs: 59000 })).rejects.toThrow("INVALID_OBSERVATION_WINDOW");
    expect(check).not.toHaveBeenCalled();
    expect(f.options.close).not.toHaveBeenCalled();
  });

  it("reports lifecycle failures immediately even if the reporting callback fails", async () => {
    const f = fixture();
    const onFailure = vi.fn(() => { throw new Error("Synthetic failed diagnostic sink"); });
    const wait = vi.fn(async (ms: number) => {
      expect(onFailure).toHaveBeenCalledWith({ stage: "checks", reason: "check_failed" });
      await f.options.wait(ms);
    });
    const result = await observePaidSession({ ...f.options, wait, onFailure, check: async () => { throw new Error("Synthetic private payload"); } });
    expect(result).toMatchObject({ checksPassed: false, durationMs: 65000, minimumDurationMet: true, cleanupConfirmed: true });
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(f.options.close).toHaveBeenCalledTimes(1);
  });

  it("does not claim the requested duration when the final heartbeat fails", async () => {
    const f = fixture();
    const onFailure = vi.fn();
    const result = await observePaidSession({ ...f.options, onFailure,
      check: async () => { f.advance(65000); },
      heartbeat: async () => { throw new Error("Synthetic final disconnect"); },
    });
    expect(result).toMatchObject({ checksPassed: true, durationMs: 65000, observationComplete: false, minimumDurationMet: false, cleanupConfirmed: true });
    expect(onFailure).toHaveBeenCalledExactlyOnceWith({ stage: "observation", reason: "observation_interrupted" });
  });
});
