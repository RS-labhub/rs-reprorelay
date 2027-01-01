import { env, type MutationCtx, type QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { reviewedExecutionPrice, TEAM_LIFETIME_BUDGET_MICROS, validReservedSpending } from "../../src/lib/domain/spending";

export type SpendingBlock = "budget_unavailable" | "budget_exhausted";
type Admission = { block: SpendingBlock; reservation: null; totalReservedMicros: null } | { block: null; reservation: NonNullable<Doc<"runs">["spendingReservation"]>; totalReservedMicros: number };

export function spendingAdmission(team: Doc<"teams">, now: number): Admission {
  const price = reviewedExecutionPrice(env.REPRORELAY_EXECUTION_PRICE, now);
  const reserved = team.spendingReservedMicros;
  if (!price || !validReservedSpending(reserved)) return { block: "budget_unavailable", reservation: null, totalReservedMicros: null };
  if (price.maximumCostMicros > TEAM_LIFETIME_BUDGET_MICROS - reserved) return { block: "budget_exhausted", reservation: null, totalReservedMicros: null };
  return { block: null, totalReservedMicros: reserved + price.maximumCostMicros, reservation: { currency: "USD", amountMicros: price.maximumCostMicros, profile: price.profile, pricingExpiresAt: price.expiresAt, reservedAt: now } };
}

export async function teamSpending(ctx: QueryCtx | MutationCtx, teamId: Doc<"teams">["_id"], now: number): Promise<SpendingBlock | null> {
  const team = await ctx.db.get("teams", teamId);
  return team ? spendingAdmission(team, now).block : "budget_unavailable";
}
