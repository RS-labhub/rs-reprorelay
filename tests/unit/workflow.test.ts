import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mastra } from "../../src/mastra";
import type { ReproductionPlan } from "../../src/lib/domain/plan";

const plan: ReproductionPlan = {
  version: 1, origin: "https://checkout.reprorelay.dev", path: "/buggy",
  actions: [{ kind: "click", selector: '[data-testid="add-ticket"]' }, { kind: "assert_text", selector: '[data-testid="total"]', expected: " $78 " }],
};
const network = vi.fn(() => Promise.reject(new Error("WORKFLOW_NETWORK_FORBIDDEN")));

beforeEach(() => { network.mockClear(); vi.stubGlobal("fetch", network); });
afterEach(() => {
  try { expect(network).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); }
});

describe("registered deterministic reproduction preflight", () => {
  it("executes the real validation step without changing the approved plan or calling a model", async () => {
    const before = structuredClone(plan);
    const run = await mastra.getWorkflow("reproductionWorkflow").createRun();
    const result = await run.start({ inputData: plan });
    expect(result.status).toBe("success");
    if (result.status === "success") expect(result.result).toEqual(before);
    expect(result.steps["validate-approved-plan"].status).toBe("success");
    expect(plan).toEqual(before);
  });

  it.each([
    ["private origin", { ...plan, origin: "https://127.0.0.1" }],
    ["unsafe path", { ...plan, path: "//other.dev/" }],
  ])("withholds workflow output for a %s rejected by the validation step", async (_label, input) => {
    const run = await mastra.getWorkflow("reproductionWorkflow").createRun();
    const result = await run.start({ inputData: input as ReproductionPlan });
    expect(result.status).toBe("failed");
    expect(result.steps["validate-approved-plan"].status).toBe("failed");
    expect(result).not.toHaveProperty("result");
  });

  it.each([
    ["arbitrary selector", { ...plan, actions: [{ kind: "assert_text", selector: "body", expected: "$78" }] }],
    ["client authority field", { ...plan, approved: true }],
  ])("rejects an input-schema violation (%s) before validation can succeed", async (_label, input) => {
    const run = await mastra.getWorkflow("reproductionWorkflow").createRun();
    await expect(run.start({ inputData: input as ReproductionPlan })).rejects.toThrow(/input|validation/i);
  });
});
