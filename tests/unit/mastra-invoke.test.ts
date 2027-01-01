import { afterEach, describe, expect, it, vi } from "vitest";
import { mastra } from "../../src/mastra";
import { summarizeRecordedObservation, validateApprovedPlan } from "../../src/mastra/invoke";
import { observationFixture } from "../fixtures/observation";
import { recordedRunInputSchema, summarizeRecordedRun } from "../../src/lib/domain/workflow-contracts";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("shared local Mastra invocation", () => {
  it("preserves the approved plan and runs the real observation continuation without network", async () => {
    const fetch = vi.fn(() => Promise.reject(new Error("NO_NETWORK"))); vi.stubGlobal("fetch", fetch);
    const source = observationFixture();
    expect(await validateApprovedPlan(source.record.plan)).toEqual(source.record.plan);
    const input = recordedRunInputSchema.parse({ version: 1, status: "completed", plan: source.record.plan, result: source.record.result });
    expect(await summarizeRecordedObservation(input)).toEqual(summarizeRecordedRun(input));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects an altered approved plan independently of worker validation", async () => {
    const workflow = mastra.getWorkflow("reproductionWorkflow"); const source = observationFixture();
    const start = vi.fn(async () => ({ status: "success", result: { ...source.record.plan, path: "/changed" } }));
    vi.spyOn(workflow, "createRun").mockResolvedValue({ start, cancel: vi.fn() } as never);
    await expect(validateApprovedPlan(source.record.plan)).rejects.toThrow("INVALID_STATE");
    expect(start).toHaveBeenCalledTimes(1);
  });

  it.each(["failed", "suspended", "tripwire", "canceled"])("sanitizes %s workflow results without retry", async status => {
    const start = vi.fn(async () => ({ status, error: "Synthetic private diagnostic" }));
    vi.spyOn(mastra.getWorkflow("reproductionWorkflow"), "createRun").mockResolvedValue({ start, cancel: vi.fn() } as never);
    await expect(validateApprovedPlan(observationFixture().record.plan)).rejects.toThrow("INVALID_STATE");
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending workflow and refuses its late successful result", async () => {
    const source = observationFixture(); const controller = new AbortController();
    const input = recordedRunInputSchema.parse({ version: 1, status: "completed", plan: source.record.plan, result: source.record.result });
    let finish!: (value: unknown) => void;
    const start = vi.fn(() => new Promise(resolve => { finish = resolve; })); const cancel = vi.fn(async () => {});
    vi.spyOn(mastra.getWorkflow("recordedObservationWorkflow"), "createRun").mockResolvedValue({ start, cancel } as never);
    const work = summarizeRecordedObservation(input, controller.signal); const rejection = expect(work).rejects.toThrow("INVALID_STATE");
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    controller.abort(); finish({ status: "success", result: summarizeRecordedRun(input) }); await rejection;
    expect(cancel).toHaveBeenCalledTimes(1); expect(start).toHaveBeenCalledTimes(1);
  });

  it("does not create a workflow after request cancellation", async () => {
    const source = observationFixture(); const controller = new AbortController(); controller.abort();
    const input = recordedRunInputSchema.parse({ version: 1, status: "completed", plan: source.record.plan, result: source.record.result });
    const create = vi.spyOn(mastra.getWorkflow("recordedObservationWorkflow"), "createRun");
    await expect(summarizeRecordedObservation(input, controller.signal)).rejects.toThrow("INVALID_STATE"); expect(create).not.toHaveBeenCalled();
  });
});
