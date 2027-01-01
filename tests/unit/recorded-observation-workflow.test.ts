import { Mastra } from "@mastra/core/mastra";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordedObservationWorkflow } from "../../src/mastra/workflows/recorded-observation";
import { summarizeRecordedRun } from "../../src/lib/domain/workflow-contracts";

const mastra = new Mastra({ workflows: { recordedObservationWorkflow } });
const plan = {
  version: 1 as const, origin: "https://checkout.reprorelay.dev", path: "/buggy",
  actions: [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }],
};
const completed = { version: 1 as const, status: "completed" as const, plan, result: { assertions: [{ step: 0, passed: false }] } };

afterEach(() => vi.unstubAllGlobals());

describe("deterministic observation workflow", () => {
  it("executes both real local Mastra steps with no network calls", async () => {
    const fetch = vi.fn(() => Promise.reject(new Error("NO_NETWORK_ALLOWED")));
    vi.stubGlobal("fetch", fetch);
    const before = JSON.stringify(completed);
    const run = await mastra.getWorkflow("recordedObservationWorkflow").createRun();
    const result = await run.start({ inputData: completed });
    expect(result.status).toBe("success");
    if (result.status === "success") expect(result.result).toEqual(summarizeRecordedRun(completed));
    expect(result.steps["validate-recorded-run"].status).toBe("success");
    expect(result.steps["summarize-recorded-observations"].status).toBe("success");
    expect(JSON.stringify(completed)).toBe(before);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["execution_failed", "cleanup_failed", "lease_expired"] as const)("preserves recorded %s through the workflow", async (failureCode) => {
    const input = { version: 1 as const, status: "failed" as const, plan, failureCode };
    const run = await mastra.getWorkflow("recordedObservationWorkflow").createRun();
    const result = await run.start({ inputData: input });
    expect(result.status).toBe("success");
    if (result.status === "success") expect(result.result).toEqual(summarizeRecordedRun(input));
  });

  it("rejects malformed recorded assertions before either step can produce a summary", async () => {
    const run = await mastra.getWorkflow("recordedObservationWorkflow").createRun();
    await expect(run.start({ inputData: { ...completed, result: { assertions: [{ step: 1, passed: true }] } } })).rejects.toThrow();
  });

  it("registers both bounded workflows in the application Mastra instance", async () => {
    const { mastra: application } = await import("../../src/mastra");
    expect(Object.keys(application.listWorkflows())).toEqual(["reproductionWorkflow", "recordedObservationWorkflow"]);
  });
});
