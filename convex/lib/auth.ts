import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type { Doc } from "../_generated/dataModel";
import type { UserIdentity } from "convex/server";
import { can, type Permission } from "../../src/lib/domain/permissions";

export function memberProfile(identity: UserIdentity): { name?: string; email?: string } {
  const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const name = clean(identity.name) || [clean(identity.givenName), clean(identity.familyName)].filter(Boolean).join(" ");
  const email = clean(identity.email);
  return {
    name: name && name.length <= 120 && !name.includes("@") ? name : undefined,
    email: identity.emailVerified === true && email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : undefined,
  };
}

export async function requireIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("UNAUTHENTICATED");
  return identity;
}

export async function requireMembership(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">): Promise<{ identity: UserIdentity; membership: Doc<"memberships"> }> {
  const identity = await requireIdentity(ctx);
  const membership = await ctx.db.query("memberships").withIndex("by_team_subject", (q) =>
    q.eq("teamId", teamId).eq("subject", identity.subject),
  ).unique();
  if (!membership) throw new ConvexError("FORBIDDEN");
  return { identity, membership };
}

export async function requirePermission(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, permission: Permission) {
  const current = await requireMembership(ctx, teamId);
  if (!can(current.membership.role, permission)) throw new ConvexError("FORBIDDEN");
  const team = await ctx.db.get("teams", teamId);
  if (!team) throw new ConvexError("NOT_FOUND");
  if (team.deletion || current.membership.retainedForDeletion) throw new ConvexError("TEAM_DELETED");
  return current;
}

export async function audit(ctx: MutationCtx, teamId: Id<"teams">, actor: string, kind: string, entityId: string) {
  await ctx.db.insert("events", { teamId, actor, kind, entityId, at: Date.now() });
}

export function bounded(value: string, max: number, label: string): string {
  const clean = value.trim();
  if (!clean || clean.length > max) throw new ConvexError(`INVALID_${label}`);
  return clean;
}
