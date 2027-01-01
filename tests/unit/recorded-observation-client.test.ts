import { afterEach, describe, expect, it, vi } from "vitest";
import { readRecordedObservation, validateObservationResponse } from "../../src/lib/ui/recorded-observation";
import { observationFixture, observationReply } from "../fixtures/observation";
import { observationRecordSnapshot } from "../../src/lib/domain/recorded-observation";

const scope = { teamId: "syntheticteam", runId: "syntheticrun" };
afterEach(() => vi.useRealTimers());

describe("recorded observation client boundary", () => {
  it("accepts only the exact currently subscribed source and assertion booleans", () => {
    const source = observationFixture(); const reply = observationReply(source);
    expect(validateObservationResponse(source.view, reply.recordSource, reply)).toEqual(reply);
    expect(() => validateObservationResponse({ ...source.view, report: { ...source.view.report, title: "Changed" } }, reply.recordSource, reply)).toThrow();
    expect(() => validateObservationResponse(source.view, reply.recordSource, { ...reply, runId: "foreignrun" })).toThrow();
    expect(() => validateObservationResponse(source.view, reply.recordSource, { ...reply, source: "old snapshot" })).toThrow();
    expect(() => validateObservationResponse(source.view, observationRecordSnapshot({ ...source.record, reportId: "changedreport" }), reply)).toThrow();
    const summary = { ...reply.summary, assertions: [{ step: 1, passed: true }, { step: 3, passed: false }] };
    expect(() => validateObservationResponse(source.view, reply.recordSource, { ...reply, summary })).toThrow();
  });

  it("requests only IDs with a bounded uncached same-origin response", async () => {
    const fetch = vi.fn(async () => Response.json(observationReply()));
    expect(await readRecordedObservation(scope, new AbortController().signal, fetch)).toEqual(observationReply());
    expect(fetch).toHaveBeenCalledWith("/api/workspace/observation?teamId=syntheticteam&runId=syntheticrun", expect.objectContaining({ credentials: "same-origin", cache: "no-store", redirect: "error" }));
  });

  it.each(["oversize", "malformed", "denied"])("rejects %s responses without retries", async kind => {
    const fetch = vi.fn(async () => kind === "oversize" ? new Response("x".repeat(64_001)) : kind === "malformed" ? new Response("not json") : new Response("private failure", { status: 403 }));
    await expect(readRecordedObservation(scope, new AbortController().signal, fetch)).rejects.toThrow(); expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(["fetch", "body"])("bounds stalled %s and ignores late completion", async stage => {
    vi.useFakeTimers(); let finish!: (value: Response) => void;
    const fetch = vi.fn(async () => stage === "fetch" ? new Promise<Response>(resolve => { finish = resolve; }) : new Response(new ReadableStream({ start() {} })));
    const work = readRecordedObservation(scope, new AbortController().signal, fetch, 50);
    const rejection = expect(work).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(51); await rejection;
    if (stage === "fetch") finish(Response.json(observationReply()));
    await vi.advanceTimersByTimeAsync(1); expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("aborts in-flight transport when its component context is discarded", async () => {
    const controller = new AbortController(); const fetch = vi.fn(async () => new Promise<Response>(() => {}));
    const work = readRecordedObservation(scope, controller.signal, fetch); const rejection = expect(work).rejects.toThrow();
    controller.abort(); await rejection; expect(fetch.mock.calls[0]).toBeDefined();
  });
});
