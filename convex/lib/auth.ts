import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { can, type Permission } from "../../src/lib/domain/permissions";

export async function requireIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("UNAUTHENTICATED");
  return identity;
}

export async function requirePermission(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, permission: Permission) {
  const identity = await requireIdentity(ctx);
  const membership = await ctx.db.query("memberships").withIndex("by_team_subject", (q) =>
    q.eq("teamId", teamId).eq("subject", identity.subject),
  ).unique();
  if (!membership || !can(membership.role, permission)) throw new ConvexError("FORBIDDEN");
  return { identity, membership };
}

export async function audit(ctx: MutationCtx, teamId: Id<"teams">, actor: string, kind: string, entityId: string) {
  await ctx.db.insert("events", { teamId, actor, kind, entityId, at: Date.now() });
}

export function bounded(value: string, max: number, label: string): string {
  const clean = value.trim();
  if (!clean || clean.length > max) throw new ConvexError(`INVALID_${label}`);
  return clean;
}
