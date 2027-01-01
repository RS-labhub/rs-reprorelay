import { ConvexError, v, type Infer } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, memberProfile, requireIdentity, requirePermission } from "./lib/auth";
import { invitationHash, validInvitationLimits, validInvitationSecret } from "../src/lib/domain/invitation";

const invitationRole = v.union(v.literal("viewer"), v.literal("developer"), v.literal("admin"));
const snapshot = v.object({ invitationId: v.id("invitations"), teamId: v.id("teams"), teamName: v.string(), role: invitationRole, expiresAt: v.number() });
const inspection = v.object({ ...snapshot.fields, alreadyMember: v.optional(v.literal(true)) });
type Inspection = Infer<typeof inspection>;
const unavailable = (): never => { throw new ConvexError("INVITATION_UNAVAILABLE"); };

function joined(invitation: Doc<"invitations">): string[] {
  return invitation.joined ?? (invitation.acceptedBy ? [invitation.acceptedBy] : []);
}

async function inspectToken(ctx: MutationCtx, token: string) {
  const identity = await requireIdentity(ctx);
  if (!validInvitationSecret(token)) return unavailable();
  const hash = await invitationHash(token);
  const invitation = await ctx.db.query("invitations").withIndex("by_hash", q => q.eq("tokenHash", hash)).unique();
  if (!invitation || invitation.state !== "pending" || invitation.expiresAt <= Date.now()) return unavailable();
  const people = joined(invitation);
  if (people.includes(identity.subject) || people.length >= (invitation.maxUses ?? 1)) return unavailable();
  const [team, issuer, existing] = await Promise.all([
    ctx.db.get("teams", invitation.teamId),
    ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", invitation.teamId).eq("subject", invitation.issuedBy)).unique(),
    ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", invitation.teamId).eq("subject", identity.subject)).unique(),
  ]);
  if (!team || team.deletion || issuer?.role !== "owner" || issuer.retainedForDeletion) return unavailable();
  if (existing?.retainedForDeletion) return unavailable();
  return { invitation, existing, subject: identity.subject, profile: memberProfile(identity), expected: { invitationId: invitation._id, teamId: team._id, teamName: team.name, role: invitation.role, expiresAt: invitation.expiresAt } };
}

export const create = mutation({
  args: { teamId: v.id("teams"), tokenHash: v.string(), role: invitationRole, grantReviewed: v.boolean(), maxUses: v.optional(v.number()), expiryHours: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ invitationId: Id<"invitations">; expiresAt: number }> => {
    const { identity } = await requirePermission(ctx, args.teamId, "member:manage");
    if (!args.grantReviewed) throw new ConvexError("INVITATION_REVIEW_REQUIRED");
    const { maxUses = 1, expiryHours = 24 } = args;
    if (!validInvitationSecret(args.tokenHash) || !validInvitationLimits(maxUses, expiryHours)) throw new ConvexError("INVALID_INVITATION");
    if (!await ctx.db.get("teams", args.teamId)) throw new ConvexError("NOT_FOUND");
    if ((await ctx.db.query("invitations").withIndex("by_team", q => q.eq("teamId", args.teamId)).take(50)).length >= 50) throw new ConvexError("INVITATION_LIMIT");
    if (await ctx.db.query("invitations").withIndex("by_hash", q => q.eq("tokenHash", args.tokenHash)).unique()) throw new ConvexError("INVALID_INVITATION");
    if (await ctx.db.query("retiredInvitationHashes").withIndex("by_hash", q => q.eq("tokenHash", args.tokenHash)).first()) throw new ConvexError("INVALID_INVITATION");
    const expiresAt = Date.now() + expiryHours * 3600000;
    const invitationId = await ctx.db.insert("invitations", { teamId: args.teamId, tokenHash: args.tokenHash, role: args.role, issuedBy: identity.subject, expiresAt, maxUses, joined: [], state: "pending" });
    await audit(ctx, args.teamId, identity.subject, "invitation.created", invitationId);
    return { invitationId, expiresAt };
  },
});
export const list = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }) => {
    await requirePermission(ctx, teamId, "member:manage");
    const invitations = await ctx.db.query("invitations").withIndex("by_team", q => q.eq("teamId", teamId)).order("desc").take(50);
    return invitations.map(invite => ({ invitationId: invite._id, role: invite.role, state: invite.state, expiresAt: invite.expiresAt, createdAt: invite._creationTime, issuedBy: invite.issuedBy, joined: joined(invite), maxUses: invite.maxUses ?? 1 }));
  },
});
export const removeUnused = mutation({
  args: { teamId: v.id("teams"), invitationId: v.id("invitations"), reviewed: v.boolean() },
  handler: async (ctx, { teamId, invitationId, reviewed }): Promise<void> => {
    const { identity } = await requirePermission(ctx, teamId, "member:manage");
    if (!reviewed) throw new ConvexError("INVITATION_REVIEW_REQUIRED");
    const invitation = await ctx.db.get("invitations", invitationId);
    if (!invitation || invitation.teamId !== teamId) throw new ConvexError("NOT_FOUND");
    if (invitation.state === "accepted" || invitation.acceptedBy || joined(invitation).length) throw new ConvexError("INVITATION_USED");
    await ctx.db.insert("retiredInvitationHashes", { tokenHash: invitation.tokenHash });
    await ctx.db.delete("invitations", invitationId);
    await audit(ctx, teamId, identity.subject, "invitation.deleted", invitationId);
  },
});

export const revoke = mutation({
  args: { teamId: v.id("teams"), invitationId: v.id("invitations") },
  handler: async (ctx, { teamId, invitationId }): Promise<void> => {
    const { identity } = await requirePermission(ctx, teamId, "member:manage");
    const invitation = await ctx.db.get("invitations", invitationId);
    if (!invitation || invitation.teamId !== teamId) throw new ConvexError("NOT_FOUND");
    if (invitation.state !== "pending") throw new ConvexError("INVITATION_UNAVAILABLE");
    await ctx.db.patch("invitations", invitationId, { state: "revoked", closedAt: Date.now() });
    await audit(ctx, teamId, identity.subject, "invitation.revoked", invitationId);
  },
});
export const inspect = mutation({
  args: { token: v.string() }, returns: inspection,
  handler: async (ctx, { token }): Promise<Inspection> => {
    const actual = await inspectToken(ctx, token);
    return actual.existing ? { ...actual.expected, alreadyMember: true } : actual.expected;
  },
});
export const accept = mutation({
  args: { token: v.string(), expected: snapshot, joinReviewed: v.boolean() }, returns: v.id("teams"),
  handler: async (ctx, { token, expected, joinReviewed }): Promise<Id<"teams">> => {
    const actual = await inspectToken(ctx, token);
    if (actual.existing) throw new ConvexError("ALREADY_MEMBER");
    if (!joinReviewed) throw new ConvexError("INVITATION_REVIEW_REQUIRED");
    if (actual.expected.invitationId !== expected.invitationId || actual.expected.teamId !== expected.teamId || actual.expected.teamName !== expected.teamName || actual.expected.role !== expected.role || actual.expected.expiresAt !== expected.expiresAt) return unavailable();
    if ((await ctx.db.query("memberships").withIndex("by_team_subject", q => q.eq("teamId", expected.teamId)).take(100)).length >= 100) throw new ConvexError("MEMBER_LIMIT");
    if ((await ctx.db.query("memberships").withIndex("by_subject_retained", q => q.eq("subject", actual.subject).eq("retainedForDeletion", undefined)).take(20)).length >= 20) throw new ConvexError("TEAM_LIMIT");
    await ctx.db.insert("memberships", { teamId: actual.invitation.teamId, subject: actual.subject, role: actual.invitation.role, invitedBy: actual.invitation.issuedBy, joinedVia: actual.invitation._id, ...actual.profile });
    const people = [...joined(actual.invitation), actual.subject];
    const full = people.length >= (actual.invitation.maxUses ?? 1);
    await ctx.db.patch("invitations", actual.invitation._id, full ? { joined: people, state: "accepted", acceptedBy: actual.subject, closedAt: Date.now() } : { joined: people });
    await audit(ctx, expected.teamId, actual.subject, "invitation.accepted", actual.invitation._id);
    await audit(ctx, expected.teamId, actual.subject, "membership.changed", actual.subject);
    return actual.invitation.teamId;
  },
});
