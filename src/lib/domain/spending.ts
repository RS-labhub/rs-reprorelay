import { z } from "zod";

export const TEAM_LIFETIME_BUDGET_MICROS = 5_000_000;
// One Anchor session, at most three minutes, provider recording disabled, no model calls.
// Change the profile whenever a billable feature or provider bound changes.
export const EXECUTION_COST_PROFILE = "anchor-session-v1";
const executionPrice = z.object({
  profile: z.literal(EXECUTION_COST_PROFILE),
  maximumCostMicros: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  expiresAt: z.number().int().positive().max(8_640_000_000_000_000),
}).strict();

export function reviewedExecutionPrice(value: string | undefined, now: number): z.infer<typeof executionPrice> | null {
  if (!value || value.length > 1024) return null;
  try {
    const parsed = executionPrice.safeParse(JSON.parse(value));
    return parsed.success && parsed.data.expiresAt > now ? parsed.data : null;
  } catch { return null; }
}

export function validReservedSpending(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= TEAM_LIFETIME_BUDGET_MICROS;
}
