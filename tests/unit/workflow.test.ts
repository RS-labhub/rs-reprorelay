import { expect, it } from "vitest";
import { mastra } from "../../src/mastra";

it("validates the approved plan in a real local Mastra workflow without model calls", async () => {
  const plan = { version: 1 as const, origin: "https://checkout.reprorelay.dev", path: "/buggy", actions: [{ kind: "assert_text" as const, selector: '[data-testid="total"]', expected: "$78" }] };
  const run = await mastra.getWorkflow("reproductionWorkflow").createRun();
  const result = await run.start({ inputData: plan });
  expect(result.status).toBe("success");
  if (result.status === "success") expect(result.result).toEqual(plan);
});
