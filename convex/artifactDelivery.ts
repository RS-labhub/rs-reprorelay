import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { audit, requirePermission } from "./lib/auth";
import { artifactStatusForSubject, quarantineArtifact, requireArtifactRun } from "./evidence";
import { can } from "../src/lib/domain/permissions";
import { ARTIFACT_GRANT_TTL_MS, MAX_ARTIFACT_GRANTS_PER_RUN, artifactRequestSchema } from "../src/lib/domain/artifact-delivery";
import { prepareEvidencePng } from "../src/lib/domain/evidence";
import { plan, runResult } from "./validators";

const requestArgs = { teamId: v.id("teams"), runId: v.id("runs"), step: v.number(), digest: v.string(), requestHash: v.string(), purpose: v.union(v.literal("upload"), v.literal("reconcile")) };
const snapshotValidator = v.object({ state: v.union(v.literal("unapproved"), v.literal("ready"), v.literal("used"), v.literal("revoked")), expiresAt: v.union(v.number(), v.null()) });
const statusValidator = v.union(v.null(), v.object({ teamId: v.id("teams"), runId: v.id("runs"), step: v.number(), evidenceId: v.id("evidence"), state: v.union(v.literal("quarantined"), v.literal("shared"), v.literal("deleted")) }));
const contextValidator = v.object({ ...requestArgs, expiresAt: v.number(), plan, result: runResult });
type RequestScope = Pick<Doc<"artifactGrants">, "teamId" | "runId" | "step" | "digest" | "requestHash" | "purpose">;
type Snapshot = { state: "unapproved" | "ready" | "used" | "revoked"; expiresAt: number | null };
function snapshot(grant: Doc<"artifactGrants"> | null): Snapshot {
  return { state: !grant ? "unapproved" : grant.revokedAt !== undefined ? "revoked" : grant.usedAt !== undefined ? "used" : "ready", expiresAt: grant?.expiresAt ?? null };
}
function validate(input: RequestScope): void {
  if (!artifactRequestSchema.safeParse(input).success) throw new ConvexError("INVALID_ARTIFACT_REQUEST");
}
async function existing(ctx: QueryCtx | MutationCtx, input: RequestScope, membership: Doc<"memberships">): Promise<Doc<"artifactGrants"> | null> {
  const grant = await ctx.db.query("artifactGrants").withIndex("by_hash", q => q.eq("requestHash", input.requestHash)).unique();
  if (grant && (grant.membershipId !== membership._id || grant.subject !== membership.subject || Object.entries(input).some(([key, value]) => grant[key as keyof RequestScope] !== value))) throw new ConvexError("ARTIFACT_GRANT_CONFLICT");
  return grant;
}

export const inspect = query({
  args: requestArgs,
  returns: v.object({ teamName: v.string(), reportTitle: v.string(), expected: v.string(), grant: snapshotValidator }),
  handler: async (ctx, input) => {
    const { membership } = await requirePermission(ctx, input.teamId, "evidence:write");
    validate(input);
    const run = await requireArtifactRun(ctx, input.teamId, input.runId, input.step);
    const grant = await existing(ctx, input, membership);
    const team = await ctx.db.get("teams", input.teamId);
    const report = await ctx.db.get("reports", run.reportId);
    const action = run.plan.actions[input.step];
    if (!team || !report || action.kind !== "assert_text") throw new ConvexError("INVALID_ARTIFACT_CONTEXT");
    return { teamName: team.name, reportTitle: report.title, expected: action.expected, grant: snapshot(grant) };
  },
});

export const authorize = mutation({
  args: { ...requestArgs, authorizeQuarantine: v.boolean(), acknowledgeAdminAccess: v.boolean() },
  returns: snapshotValidator,
  handler: async (ctx, { authorizeQuarantine, acknowledgeAdminAccess, ...input }): Promise<Snapshot> => {
    const { membership } = await requirePermission(ctx, input.teamId, "evidence:write");
    validate(input);
    await requireArtifactRun(ctx, input.teamId, input.runId, input.step);
    if (!authorizeQuarantine || !acknowledgeAdminAccess) throw new ConvexError("EXPLICIT_UPLOAD_REQUIRED");
    const prior = await existing(ctx, input, membership);
    if (prior) return snapshot(prior); // Lost approval responses cannot renew or reassign authority.
    const grants = await ctx.db.query("artifactGrants").withIndex("by_team_run", q => q.eq("teamId", input.teamId).eq("runId", input.runId)).take(MAX_ARTIFACT_GRANTS_PER_RUN);
    if (grants.length >= MAX_ARTIFACT_GRANTS_PER_RUN) throw new ConvexError("ARTIFACT_GRANT_LIMIT");
    const expiresAt = Date.now() + ARTIFACT_GRANT_TTL_MS;
    const id = await ctx.db.insert("artifactGrants", { ...input, subject: membership.subject, membershipId: membership._id, expiresAt });
    await audit(ctx, input.teamId, membership.subject, "evidence.delivery_authorized", id);
    return { state: "ready", expiresAt };
  },
});

export const revoke = mutation({
  args: { teamId: v.id("teams"), requestHash: v.string() }, returns: v.null(),
  handler: async (ctx, { teamId, requestHash }) => {
    const { membership } = await requirePermission(ctx, teamId, "evidence:write");
    const grant = await ctx.db.query("artifactGrants").withIndex("by_hash", q => q.eq("requestHash", requestHash)).unique();
    if (!grant || grant.teamId !== teamId || grant.membershipId !== membership._id || grant.subject !== membership.subject) throw new ConvexError("FORBIDDEN");
    if (grant.revokedAt === undefined) {
      await ctx.db.patch("artifactGrants", grant._id, { revokedAt: Date.now() });
      await audit(ctx, teamId, membership.subject, "evidence.delivery_revoked", grant._id);
    }
    return null;
  },
});

// Only HTTP actions call these functions, after hashing the bearer proof in memory.
// No WorkOS token, capability secret, actor or client-selected run crosses this internal boundary.
async function requireGrant(ctx: QueryCtx | MutationCtx, requestHash: string, upload: boolean, checkedAt: number) {
  const grant = await ctx.db.query("artifactGrants").withIndex("by_hash", q => q.eq("requestHash", requestHash)).unique();
  if (!grant || grant.revokedAt !== undefined || grant.expiresAt <= checkedAt || upload && grant.purpose !== "upload") throw new ConvexError("ARTIFACT_ACCESS_DENIED");
  const [membership, team] = await Promise.all([ctx.db.get("memberships", grant.membershipId), ctx.db.get("teams", grant.teamId)]);
  if (!membership || membership.subject !== grant.subject || membership.teamId !== grant.teamId || membership.retainedForDeletion || !can(membership.role, "evidence:write") || !team || team.deletion) throw new ConvexError("ARTIFACT_ACCESS_DENIED");
  const run = await requireArtifactRun(ctx, grant.teamId, grant.runId, grant.step);
  return { grant, membership, run };
}

export const context = internalQuery({
  args: { requestHash: v.string(), checkedAt: v.number() }, returns: contextValidator,
  handler: async (ctx, { requestHash, checkedAt }) => {
    const { grant, run } = await requireGrant(ctx, requestHash, true, checkedAt);
    if (grant.usedAt !== undefined) throw new ConvexError("ARTIFACT_ALREADY_SUBMITTED");
    if (!run.result) throw new ConvexError("INVALID_ARTIFACT_CONTEXT");
    return { teamId: grant.teamId, runId: grant.runId, step: grant.step, digest: grant.digest, requestHash, purpose: grant.purpose, expiresAt: grant.expiresAt, plan: run.plan, result: run.result };
  },
});
export const status = internalQuery({
  args: { requestHash: v.string(), checkedAt: v.number() }, returns: statusValidator,
  handler: async (ctx, { requestHash, checkedAt }) => {
    const { grant, membership } = await requireGrant(ctx, requestHash, false, checkedAt);
    return artifactStatusForSubject(ctx, grant.teamId, grant.runId, grant.step, grant.subject, membership.role);
  },
});
export const deliver = internalMutation({
  args: { requestHash: v.string(), png: v.bytes() }, returns: statusValidator,
  handler: async (ctx, { requestHash, png }) => {
    const { grant } = await requireGrant(ctx, requestHash, true, Date.now());
    if (grant.usedAt !== undefined) throw new ConvexError("ARTIFACT_ALREADY_SUBMITTED");
    let clean: ArrayBuffer;
    try { clean = prepareEvidencePng(png).png; } catch { throw new ConvexError("INVALID_EVIDENCE_PNG"); }
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", clean)), byte => byte.toString(16).padStart(2, "0")).join("");
    if (digest !== grant.digest) throw new ConvexError("ARTIFACT_CONFLICT");
    const result = await quarantineArtifact(ctx, grant.teamId, grant.runId, grant.step, clean, grant.subject);
    await ctx.db.patch("artifactGrants", grant._id, { usedAt: Date.now() });
    return result;
  },
});
