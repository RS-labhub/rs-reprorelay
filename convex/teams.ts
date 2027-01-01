import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, bounded, memberProfile, requireIdentity, requireMembership, requirePermission } from "./lib/auth";
import { role } from "./validators";

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const owned = await ctx.db.query("memberships").withIndex("by_subject_retained", (q) => q.eq("subject", identity.subject).eq("retainedForDeletion", undefined)).take(21);
    if (owned.length >= 20) throw new ConvexError("TEAM_LIMIT");
    const teamId = await ctx.db.insert("teams", { name: bounded(args.name, 80, "NAME"), createdBy: identity.subject, spendingReservedMicros: 0 });
    await ctx.db.insert("memberships", { teamId, subject: identity.subject, role: "owner", ...memberProfile(identity) });
    await audit(ctx, teamId, identity.subject, "team.created", teamId);
    return teamId;
  },
});

export const rename = mutation({
  args: { teamId: v.id("teams"), expectedTeamName: v.string(), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { teamId, expectedTeamName, name }): Promise<null> => {
    const { identity } = await requirePermission(ctx, teamId, "team:rename");
    const team = await ctx.db.get("teams", teamId);
    if (!team) throw new ConvexError("NOT_FOUND");
    if (team.name !== expectedTeamName) throw new ConvexError("TEAM_CHANGED");
    const clean = bounded(name, 80, "NAME");
    if (team.name === clean) return null;
    await ctx.db.patch("teams", teamId, { name: clean });
    await audit(ctx, teamId, identity.subject, "team.renamed", teamId);
    return null;
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const identity = await requireIdentity(ctx);
    const memberships = await ctx.db.query("memberships").withIndex("by_subject_retained", (q) => q.eq("subject", identity.subject).eq("retainedForDeletion", undefined)).take(100);
    return Promise.all(memberships.map(async (member) => { const team = await ctx.db.get("teams", member.teamId); return { team: team?.deletion ? null : team, role: member.role }; }));
  },
});

export const members = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    const { membership, identity } = await requirePermission(ctx, teamId, "read");
    const rows = await ctx.db.query("memberships").withIndex("by_team_subject", (q) => q.eq("teamId", teamId)).take(100);
    return rows.map((row): Doc<"memberships"> => {
      const { email, ...member } = row;
      const self = member.subject === identity.subject ? memberProfile(identity) : undefined;
      const visible = { ...member, name: self?.name ?? member.name };
      return membership.role === "owner" ? { ...visible, email: self?.email ?? email } : visible;
    });
  },
});

// Older memberships lack joinedVia, but acceptance was audited after insertion.
export const hasLegacyJoin = query({
  args: { teamId: v.id("teams"), membershipId: v.id("memberships") },
  returns: v.boolean(),
  handler: async (ctx, { teamId, membershipId }): Promise<boolean> => {
    await requirePermission(ctx, teamId, "read");
    const member = await ctx.db.get("memberships", membershipId);
    if (!member || member.teamId !== teamId || member.retainedForDeletion || member.invitedBy || member.joinedVia) return false;
    const acceptance = await ctx.db.query("events").withIndex("by_team_actor_kind", q =>
      q.eq("teamId", teamId).eq("actor", member.subject).eq("kind", "invitation.accepted").gte("_creationTime", member._creationTime)
    ).first();
    return acceptance !== null;
  },
});

export const confirmProfile = mutation({
  args: { teamId: v.id("teams"), membershipId: v.id("memberships") },
  returns: v.null(),
  handler: async (ctx, { teamId, membershipId }): Promise<null> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    if (membership._id !== membershipId) throw new ConvexError("FORBIDDEN");
    if (!membership.profileConfirmed) {
      await ctx.db.patch("memberships", membership._id, { profileConfirmed: true });
      await audit(ctx, teamId, identity.subject, "membership.profile_confirmed", membership._id);
    }
    return null;
  },
});

export const refreshProfile = mutation({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }): Promise<void> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    const profile = memberProfile(identity);
    if (!profile.name && !profile.email) throw new ConvexError("PROFILE_UNAVAILABLE");
    await ctx.db.patch("memberships", membership._id, profile);
    await audit(ctx, teamId, identity.subject, "membership.profile_refreshed", identity.subject);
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
      await ctx.db.insert("memberships", { teamId: args.teamId, subject, role: args.role, invitedBy: identity.subject });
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

export const leave = mutation({
  args: { teamId: v.id("teams"), expectedTeamName: v.string(), leaveReviewed: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { teamId, expectedTeamName, leaveReviewed }): Promise<null> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    if (!leaveReviewed) throw new ConvexError("LEAVE_REVIEW_REQUIRED");
    const team = await ctx.db.get("teams", teamId);
    if (!team) throw new ConvexError("NOT_FOUND");
    if (team.name !== expectedTeamName) throw new ConvexError("TEAM_CHANGED");
    if (membership.role === "owner") {
      const owners = await ctx.db.query("memberships").withIndex("by_team_role", q => q.eq("teamId", teamId).eq("role", "owner")).take(2);
      if (owners.length < 2) throw new ConvexError("LAST_OWNER");
    }
    await ctx.db.delete("memberships", membership._id);
    await audit(ctx, teamId, identity.subject, "membership.left", identity.subject);
    return null;
  },
});

export const events = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "read");
    return ctx.db.query("events").withIndex("by_team", (q) => q.eq("teamId", teamId)).order("desc").take(100);
  },
});

type DeletionBlocker = "members" | "targets" | "reports" | "runs" | "evidence" | "proposals" | "invitations" | "captures" | "workers";
async function deletionBlockers(ctx: QueryCtx | MutationCtx, teamId: Id<"teams">, membershipId: Id<"memberships">): Promise<DeletionBlocker[]> {
  const [members, target, report, run, evidence, proposal, invitation, capture, worker, video] = await Promise.all([
    ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", teamId)).take(2),
    ctx.db.query("targets").withIndex("by_team", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("reports").withIndex("by_team", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("runs").withIndex("by_team_status", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("evidence").withIndex("by_team_run", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("patchProposals").withIndex("by_team", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("invitations").withIndex("by_team", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("captures").withIndex("by_team_report", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("workers").withIndex("by_team", q => q.eq("teamId", teamId)).first(),
    ctx.db.query("replayVideos").withIndex("by_team", q => q.eq("teamId", teamId)).first(),
  ]);
  const blockers: DeletionBlocker[] = [];
  if (members.length !== 1 || members[0]._id !== membershipId) blockers.push("members");
  if (target) blockers.push("targets");
  if (report) blockers.push("reports");
  if (run) blockers.push("runs");
  if (evidence || video) blockers.push("evidence");
  if (proposal) blockers.push("proposals");
  if (invitation) blockers.push("invitations");
  if (capture) blockers.push("captures");
  if (worker) blockers.push("workers");
  return blockers;
}

export const deletionContext = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }): Promise<{ teamId: Id<"teams">; teamName: string; blockers: DeletionBlocker[]; canDelete: boolean }> => {
    const { membership } = await requirePermission(ctx, teamId, "member:manage");
    const team = await ctx.db.get("teams", teamId);
    if (!team) throw new ConvexError("NOT_FOUND");
    const blockers = await deletionBlockers(ctx, teamId, membership._id);
    return { teamId, teamName: team.name, blockers, canDelete: blockers.length === 0 };
  },
});

export const deleteEmpty = mutation({
  args: { teamId: v.id("teams"), expectedTeamName: v.string(), typedTeamName: v.string(), deletionReviewed: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { teamId, expectedTeamName, typedTeamName, deletionReviewed }): Promise<null> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "member:manage");
    if (!deletionReviewed) throw new ConvexError("DELETION_REVIEW_REQUIRED");
    const team = await ctx.db.get("teams", teamId);
    if (!team) throw new ConvexError("NOT_FOUND");
    if (team.name !== expectedTeamName) throw new ConvexError("TEAM_CHANGED");
    if (typedTeamName !== team.name) throw new ConvexError("DELETION_NAME_REQUIRED");
    if ((await deletionBlockers(ctx, teamId, membership._id)).length) throw new ConvexError("TEAM_NOT_EMPTY");
    await ctx.db.patch("teams", teamId, { deletion: { by: identity.subject, at: Date.now() } });
    await ctx.db.patch("memberships", membership._id, { retainedForDeletion: true });
    await audit(ctx, teamId, identity.subject, "team.deleted_empty", teamId);
    return null;
  },
});

export const deleted = query({
  args: {},
  handler: async (ctx): Promise<{ entries: { teamId: Id<"teams">; teamName: string; deletedAt: number }[]; hasMore: boolean }> => {
    const identity = await requireIdentity(ctx);
    const memberships = await ctx.db.query("memberships").withIndex("by_subject_retained", q => q.eq("subject", identity.subject).eq("retainedForDeletion", true)).order("desc").take(21);
    const entries: { teamId: Id<"teams">; teamName: string; deletedAt: number }[] = [];
    for (const member of memberships.slice(0, 20)) {
      const team = await ctx.db.get("teams", member.teamId);
      if (member.role === "owner" && team?.deletion?.by === identity.subject) entries.push({ teamId: team._id, teamName: team.name, deletedAt: team.deletion.at });
    }
    return { entries, hasMore: memberships.length > 20 };
  },
});

export const deletionAudit = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }): Promise<{ teamId: Id<"teams">; teamName: string; deletedAt: number; events: Doc<"events">[]; hasMore: boolean }> => {
    const { identity, membership } = await requireMembership(ctx, teamId);
    if (membership.role !== "owner" || !membership.retainedForDeletion) throw new ConvexError("FORBIDDEN");
    const team = await ctx.db.get("teams", teamId);
    if (!team?.deletion || team.deletion.by !== identity.subject) throw new ConvexError("FORBIDDEN");
    const events = await ctx.db.query("events").withIndex("by_team", q => q.eq("teamId", teamId)).order("desc").take(101);
    return { teamId, teamName: team.name, deletedAt: team.deletion.at, events: events.slice(0, 100), hasMore: events.length > 100 };
  },
});
