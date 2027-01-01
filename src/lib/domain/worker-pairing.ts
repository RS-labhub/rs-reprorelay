import { z } from "zod";
import { roles } from "./permissions";
import { teamIdSchema, workerIdSchema } from "./worker";
import { dispatchPolicySchema } from "./dispatch";

export const comparisonSchema = z.string().regex(/^[A-F0-9]{4}-[A-F0-9]{4}$/);
const timestamp = z.number().int().positive().max(8_640_000_000_000_000);
export const pairingContextSchema = z.object({
  requestId: workerIdSchema,
  comparison: comparisonSchema,
  expiresAt: timestamp,
  state: z.enum(["pending", "approving", "approved", "redeemed"]),
  teams: z.array(z.object({ id: teamIdSchema, name: z.string().min(1).max(80), role: z.enum(roles) }).strict()).max(100),
  teamId: teamIdSchema.nullable(),
  accessExpiresAt: timestamp.nullable(),
  executionEnabled: z.boolean(),
  runId: teamIdSchema.optional(),
  dispatch: dispatchPolicySchema.optional(),
}).strict().superRefine((context, ctx) => {
  if (context.dispatch && context.runId) ctx.addIssue({ code: "custom", message: "Conflicting execution scope" });
  if (["approved", "redeemed"].includes(context.state) && (!context.teamId || !context.accessExpiresAt)) ctx.addIssue({ code: "custom", message: "Missing grant scope" });
  if (["pending", "approving"].includes(context.state) && (context.teamId !== null || context.accessExpiresAt !== null)) ctx.addIssue({ code: "custom", message: "Unexpected grant scope" });
  if (new Set(context.teams.map((team) => team.id)).size !== context.teams.length) ctx.addIssue({ code: "custom", message: "Duplicate membership" });
});
export type PairingContext = z.infer<typeof pairingContextSchema>;
