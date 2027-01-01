import { createStep, createWorkflow } from "@mastra/core/workflows";
import { buildPlan, planSchema } from "../../lib/domain/plan";

const validateApprovedPlan = createStep({
  id: "validate-approved-plan",
  inputSchema: planSchema,
  outputSchema: planSchema,
  execute: async ({ inputData }) => buildPlan(inputData),
});

// No LLM interprets the report or changes approved actions. Browser execution is outside
// Mastra retries and requires a Convex claim + explicit operator spending opt-in.
export const reproductionWorkflow = createWorkflow({
  id: "reproduction-plan",
  inputSchema: planSchema,
  outputSchema: planSchema,
  options: { validateInputs: true, autoRestartActiveRuns: false },
}).then(validateApprovedPlan).commit();
