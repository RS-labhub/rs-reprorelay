import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { audit, bounded, requirePermission } from "./lib/auth";
import { publicOrigin } from "../src/lib/domain/plan";

export const register = mutation({
  args: { teamId: v.id("teams"), name: v.string(), origin: v.string(), authorizedToTest: v.boolean() },
  handler: async (ctx, args) => {
    const { identity } = await requirePermission(ctx, args.teamId, "target:manage");
    if (!args.authorizedToTest) throw new ConvexError("AUTHORIZATION_ATTESTATION_REQUIRED");
    const origin = publicOrigin(args.origin);
    const existing = await ctx.db.query("targets").withIndex("by_team_origin", (q) => q.eq("teamId", args.teamId).eq("origin", origin)).unique();
    if (existing) throw new ConvexError("TARGET_EXISTS");
    const targets = await ctx.db.query("targets").withIndex("by_team", (q) => q.eq("teamId", args.teamId)).take(50);
    if (targets.length >= 50) throw new ConvexError("TARGET_LIMIT");
    const id = await ctx.db.insert("targets", { teamId: args.teamId, name: bounded(args.name, 80, "NAME"), origin, enabled: true, createdBy: identity.subject });
    await audit(ctx, args.teamId, identity.subject, "target.registered", id);
    return id;
  },
});

export const list = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    return ctx.db.query("targets").withIndex("by_team", (q) => q.eq("teamId", teamId)).take(50);
  },
});

export const setEnabled = mutation({
  args: { targetId: v.id("targets"), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const target = await ctx.db.get("targets", args.targetId);
    if (!target) throw new ConvexError("NOT_FOUND");
    const { identity } = await requirePermission(ctx, target.teamId, "target:manage");
    await ctx.db.patch("targets", target._id, { enabled: args.enabled });
    await audit(ctx, target.teamId, identity.subject, args.enabled ? "target.enabled" : "target.disabled", target._id);
  },
});
