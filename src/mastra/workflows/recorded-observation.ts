import { createStep, createWorkflow } from "@mastra/core/workflows";
import { recordedRunInputSchema, recordedObservationSummarySchema, summarizeRecordedRun } from "../../lib/domain/workflow-contracts";

const validateRecordedRun = createStep({
  id: "validate-recorded-run",
  inputSchema: recordedRunInputSchema,
  outputSchema: recordedRunInputSchema,
  execute: async ({ inputData }) => recordedRunInputSchema.parse(inputData),
});

const summarizeRecordedObservations = createStep({
  id: "summarize-recorded-observations",
  inputSchema: recordedRunInputSchema,
  outputSchema: recordedObservationSummarySchema,
  execute: async ({ inputData }) => summarizeRecordedRun(inputData),
});

// Deliberately not registered in the application, worker, routes or an automatic schedule.
// Future callers must read authorized Convex records first; this workflow has no clients or tools.
export const recordedObservationWorkflow = createWorkflow({
  id: "recorded-observation",
  inputSchema: recordedRunInputSchema,
  outputSchema: recordedObservationSummarySchema,
  options: { validateInputs: true, autoRestartActiveRuns: false },
}).then(validateRecordedRun).then(summarizeRecordedObservations).commit();
