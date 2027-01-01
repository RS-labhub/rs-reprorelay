import { z } from "zod";

export const DISPATCH_HEARTBEAT_MS = 10_000;
export const DISPATCH_STALE_MS = 45_000;
export const DISPATCH_POLL_MS = 5_000;
export const MAX_DISPATCH_RUNS = 5;
export const dispatchPolicySchema = z.object({ maxRuns: z.number().int().min(1).max(MAX_DISPATCH_RUNS) }).strict();
export type DispatchPolicy = z.infer<typeof dispatchPolicySchema>;
export const executionStages = ["claimed", "validating", "executing", "cleanup", "recording"] as const;
export const executionStageSchema = z.enum(executionStages);
export type ExecutionStage = z.infer<typeof executionStageSchema>;
export const executionStageLabels: Record<ExecutionStage, string> = { claimed: "Claim recorded", validating: "Validating approved plan", executing: "Executing browser plan", cleanup: "Cleaning up browser session", recording: "Recording outcome" };
