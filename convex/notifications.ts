import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { issueContext } from "./lib/notifications";

type Entry = {
  id: Id<"notifications">; runId: Id<"runs">; kind: Doc<"notifications">["kind"];
  reportTitle: string; targetName: string; recordedAt: number; read: boolean;
};

async function visibleEntry(ctx: QueryCtx | MutationCtx, item: Doc<"notifications">): Promise<Entry | null> {
  const run = await ctx.db.get("runs", item.runId);
  if (!run || run.teamId !== item.teamId) return null;
  const context = await issueContext(ctx, run);
  if (!context || context.kind !== item.kind) return null;
  return { id: item._id, runId: run._id, kind: item.kind, reportTitle: context.report.title, targetName: context.target.name, recordedAt: item.recordedAt, read: item.readAt !== undefined };
}

export const list = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, { teamId }): Promise<{ teamId: Id<"teams">; entries: Entry[]; hasMore: boolean; omitted: boolean }> => {
    const { membership } = await requirePermission(ctx, teamId, "read");
    const rows = await ctx.db.query("notifications").withIndex("by_team_recipient", q => q.eq("teamId", teamId).eq("recipientMembershipId", membership._id)).order("desc").take(51);
    const entries = await Promise.all(rows.slice(0, 50).map(item => visibleEntry(ctx, item)));
    return { teamId, entries: entries.filter((entry): entry is Entry => entry !== null), hasMore: rows.length > 50, omitted: entries.some(entry => entry === null) };
  },
});

export const setRead = mutation({
  args: { teamId: v.id("teams"), notificationId: v.id("notifications"), read: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { teamId, notificationId, read }): Promise<null> => {
    const { identity, membership } = await requirePermission(ctx, teamId, "read");
    const item = await ctx.db.get("notifications", notificationId);
    if (!item || item.teamId !== teamId || item.recipientMembershipId !== membership._id || !await visibleEntry(ctx, item)) throw new ConvexError("NOT_FOUND");
    if ((item.readAt !== undefined) === read) return null;
    await ctx.db.patch("notifications", item._id, { readAt: read ? Date.now() : undefined });
    await audit(ctx, teamId, identity.subject, "notification.state_changed", membership._id);
    return null;
  },
});
