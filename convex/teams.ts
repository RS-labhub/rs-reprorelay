import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { audit, bounded, requireIdentity, requirePermission } from "./lib/auth";
import { role } from "./validators";

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const owned = await ctx.db.query("memberships").withIndex("by_subject", (q) => q.eq("subject", identity.subject)).take(21);
    if (owned.length >= 20) throw new ConvexError("TEAM_LIMIT");
    const teamId = await ctx.db.insert("teams", { name: bounded(args.name, 80, "NAME"), createdBy: identity.subject });
    await ctx.db.insert("memberships", { teamId, subject: identity.subject, role: "owner" });
    await audit(ctx, teamId, identity.subject, "team.created", teamId);
    return teamId;
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const identity = await requireIdentity(ctx);
    const memberships = await ctx.db.query("memberships").withIndex("by_subject", (q) => q.eq("subject", identity.subject)).take(100);
    return Promise.all(memberships.map(async (member) => ({ team: await ctx.db.get("teams", member.teamId), role: member.role })));
  },
});

export const members = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    return ctx.db.query("memberships").withIndex("by_team_subject", (q) => q.eq("teamId", teamId)).take(100);
  },
});

export const setMember = mutation({
  args: { teamId: v.id("teams"), subject: v.string(), role },
  handler: async (ctx, args) => {
    const { identity } = await requirePermission(ctx, args.teamId, "member:manage");
    const subject = bounded(args.subject, 160, "SUBJECT");
    if (!/^user_[a-zA-Z0-9]+$/.test(subject)) throw new ConvexError("INVALID_WORKOS_SUBJECT");
    const member = await ctx.db.query("memberships").withIndex("by_team_subject", (q) => q.eq("teamId", args.teamId).eq("subject", subject)).unique();
    if (member?.role === "owner" && args.role !== "owner") {
      const owners = await ctx.db.query("memberships").withIndex("by_team_role", (q) => q.eq("teamId", args.teamId).eq("role", "owner")).take(2);
      if (owners.length < 2) throw new ConvexError("LAST_OWNER");
    }
    if (member) await ctx.db.patch("memberships", member._id, { role: args.role });
    else {
      const members = await ctx.db.query("memberships").withIndex("by_team_subject", (q) => q.eq("teamId", args.teamId)).take(100);
      if (members.length >= 100) throw new ConvexError("MEMBER_LIMIT");
      await ctx.db.insert("memberships", { teamId: args.teamId, subject, role: args.role });
    }
    await audit(ctx, args.teamId, identity.subject, "membership.changed", subject);
  },
});

export const removeMember = mutation({
  args: { teamId: v.id("teams"), subject: v.string() },
  handler: async (ctx, args) => {
    const { identity } = await requirePermission(ctx, args.teamId, "member:manage");
    const member = await ctx.db.query("memberships").withIndex("by_team_subject", (q) => q.eq("teamId", args.teamId).eq("subject", args.subject)).unique();
    if (!member) throw new ConvexError("NOT_FOUND");
    if (member.role === "owner") {
      const owners = await ctx.db.query("memberships").withIndex("by_team_role", (q) => q.eq("teamId", args.teamId).eq("role", "owner")).take(2);
      if (owners.length < 2) throw new ConvexError("LAST_OWNER");
    }
    await ctx.db.delete("memberships", member._id);
    await audit(ctx, args.teamId, identity.subject, "membership.removed", member.subject);
  },
});

export const events = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    return ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", teamId)).order("desc").take(100);
  },
});
