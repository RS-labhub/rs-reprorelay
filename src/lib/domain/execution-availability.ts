import { z } from "zod";
import { teamIdSchema } from "./worker";

export const executionScopeSchema = z.object({ teamId: teamIdSchema, runId: teamIdSchema }).strict();
export type ExecutionScope = z.infer<typeof executionScopeSchema>;
export const executionAvailabilitySchema = executionScopeSchema.extend({ gate: z.enum(["enabled", "disabled"]), worker: z.literal("unconfirmed") }).strict();
export type ExecutionAvailability = z.infer<typeof executionAvailabilitySchema>;
