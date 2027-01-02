import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { failureCode, issueKind, plan, role, runResult, runStatus, verificationSource } from "./validators";

export default defineSchema({
  teams: defineTable({ name: v.string(), createdBy: v.string(), spendingReservedMicros: v.optional(v.number()), deletion: v.optional(v.object({ by: v.string(), at: v.number() })) }),
  invitations: defineTable({
    teamId: v.id("teams"), tokenHash: v.string(), role: v.union(v.literal("viewer"), v.literal("developer"), v.literal("admin")),
    issuedBy: v.string(), expiresAt: v.number(), state: v.union(v.literal("pending"), v.literal("revoked"), v.literal("accepted")),
    acceptedBy: v.optional(v.string()), closedAt: v.optional(v.number()),
    maxUses: v.optional(v.number()), joined: v.optional(v.array(v.string())),
  }).index("by_team", ["teamId"]).index("by_hash", ["tokenHash"]),
  retiredInvitationHashes: defineTable({ tokenHash: v.string() }).index("by_hash", ["tokenHash"]),
  memberships: defineTable({ teamId: v.id("teams"), subject: v.string(), role, retainedForDeletion: v.optional(v.literal(true)),
    name: v.optional(v.string()), email: v.optional(v.string()), invitedBy: v.optional(v.string()), joinedVia: v.optional(v.id("invitations")),
    profileConfirmed: v.optional(v.literal(true)),
  })
    .index("by_subject", ["subject"])
    .index("by_subject_retained", ["subject", "retainedForDeletion"])
    .index("by_team_subject", ["teamId", "subject"])
    .index("by_team_role", ["teamId", "role"]),
  targets: defineTable({ teamId: v.id("teams"), name: v.string(), origin: v.string(), enabled: v.boolean(), createdBy: v.string(), captureEnabled: v.optional(v.boolean()) })
    .index("by_team", ["teamId"])
    .index("by_team_origin", ["teamId", "origin"]),
  reports: defineTable({ teamId: v.id("teams"), targetId: v.id("targets"), title: v.string(), description: v.string(), createdBy: v.string(), revision: v.optional(v.number()) })
    .index("by_team", ["teamId"]),
  captures: defineTable({
    teamId: v.id("teams"), reportId: v.id("reports"), targetId: v.id("targets"),
    uploaderMembershipId: v.id("memberships"), requestId: v.string(), createdAt: v.number(),
    state: v.union(v.literal("quarantined"), v.literal("shared"), v.literal("deleted")), plan: v.optional(plan),
    uploadedBy: v.optional(v.string()), reviewedBy: v.optional(v.string()), sharedAt: v.optional(v.number()),
    expiresAt: v.number(), deletedAt: v.optional(v.number()), deletionReason: v.optional(v.union(v.literal("manual"), v.literal("expired"))),
  }).index("by_team_report", ["teamId", "reportId"]).index("by_team_request", ["teamId", "requestId"]),
  runs: defineTable({
    teamId: v.id("teams"), reportId: v.id("reports"), targetId: v.id("targets"),
    plan, status: runStatus, requestedBy: v.string(), captureId: v.optional(v.id("captures")),
    recordVideo: v.optional(v.literal(true)), videoApproved: v.optional(v.literal(true)),
    approvedBy: v.optional(v.string()), approvedAt: v.optional(v.number()),
    claimedBy: v.optional(v.string()), leaseUntil: v.optional(v.number()),
    spendingReservation: v.optional(v.object({ currency: v.literal("USD"), amountMicros: v.number(), profile: v.literal("anchor-session-v1"), pricingExpiresAt: v.number(), reservedAt: v.number() })),
    workerId: v.optional(v.id("workers")),
    progress: v.optional(v.object({ stage: v.union(v.literal("claimed"), v.literal("validating"), v.literal("executing"), v.literal("cleanup"), v.literal("recording")), at: v.number() })),
    completedAt: v.optional(v.number()), result: v.optional(runResult), failureCode: v.optional(failureCode),
    browserSession: v.optional(v.object({
      state: v.union(v.literal("creating"), v.literal("active"), v.literal("closed")),
      creationAt: v.number(), sessionId: v.optional(v.string()), closedAt: v.optional(v.number()),
      closureSource: v.optional(v.union(v.literal("worker"), v.literal("cleanup"), v.literal("operator_review"))),
      cleanupAttempts: v.number(), cleanupUntil: v.optional(v.number()), cleanupBy: v.optional(v.string()), cleanupUncertain: v.optional(v.boolean()),
    })),
    verification: v.optional(v.object({ sourceRunId: v.id("runs"), source: verificationSource })),
  }).index("by_team", ["teamId"]).index("by_team_status", ["teamId", "status"]).index("by_team_status_lease", ["teamId", "status", "leaseUntil"]).index("by_team_session", ["teamId", "browserSession.state"]).index("by_report", ["reportId"]).index("by_team_source", ["teamId", "verification.sourceRunId"]).index("by_team_capture", ["teamId", "captureId"]),
  workers: defineTable({
    teamId: v.id("teams"), subject: v.string(), membershipId: v.id("memberships"),
    maxRuns: v.number(), claims: v.number(), expiresAt: v.number(), lastSeenAt: v.number(),
    state: v.union(v.literal("waiting"), v.literal("busy"), v.literal("stopped")), activeRunId: v.optional(v.id("runs")),
  }).index("by_team", ["teamId"]),
  events: defineTable({ teamId: v.id("teams"), actor: v.string(), kind: v.string(), entityId: v.string(), at: v.number() })
    .index("by_team", ["teamId"])
    .index("by_team_kind_at", ["teamId", "kind", "at"])
    .index("by_team_actor_kind", ["teamId", "actor", "kind"])
    .index("by_team_entity_at", ["teamId", "entityId", "at"]),
  notifications: defineTable({
    teamId: v.id("teams"), recipientMembershipId: v.id("memberships"), runId: v.id("runs"),
    kind: issueKind, recordedAt: v.number(), readAt: v.optional(v.number()),
  }).index("by_team_recipient", ["teamId", "recipientMembershipId"])
    .index("by_recipient_run", ["recipientMembershipId", "runId"]),
  artifactGrants: defineTable({
    teamId: v.id("teams"), runId: v.id("runs"), step: v.number(), digest: v.string(), requestHash: v.string(),
    purpose: v.union(v.literal("upload"), v.literal("reconcile")),
    subject: v.string(), membershipId: v.id("memberships"), expiresAt: v.number(),
    usedAt: v.optional(v.number()), revokedAt: v.optional(v.number()),
  }).index("by_hash", ["requestHash"]).index("by_team_run", ["teamId", "runId"]),
  evidence: defineTable({
    teamId: v.id("teams"), runId: v.id("runs"), uploadedBy: v.string(), source: v.literal("manual"),
    artifactStep: v.optional(v.number()), artifactDigest: v.optional(v.string()),
    state: v.union(v.literal("quarantined"), v.literal("shared"), v.literal("deleted")),
    storageId: v.optional(v.id("_storage")), expiresAt: v.optional(v.number()),
    width: v.optional(v.number()), height: v.optional(v.number()), byteLength: v.optional(v.number()),
    reviewedBy: v.optional(v.string()), reviewedAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()), deletionReason: v.optional(v.union(v.literal("manual"), v.literal("expired"))),
  }).index("by_team_run", ["teamId", "runId"]).index("by_team_expiry", ["teamId", "expiresAt"])
    .index("by_expiry", ["expiresAt"]).index("by_storage", ["storageId"]),
  evidenceFiles: defineTable({
    teamId: v.id("teams"), evidenceId: v.id("evidence"), storageId: v.id("_storage"), expiresAt: v.number(),
  }).index("by_expiry", ["expiresAt"]).index("by_storage", ["storageId"]),
  evidenceRetentionCursors: defineTable({
    kind: v.union(v.literal("evidence"), v.literal("files")), cutoff: v.number(), cursor: v.union(v.string(), v.null()),
  }).index("by_kind", ["kind"]),
  replayVideos: defineTable({
    teamId: v.id("teams"), reportId: v.id("reports"), targetId: v.id("targets"), runId: v.id("runs"),
    uploadedBy: v.string(), uploaderMembershipId: v.id("memberships"), createdAt: v.number(), expiresAt: v.number(), ingestUntil: v.number(),
    state: v.union(v.literal("ingesting"), v.literal("quarantined"), v.literal("shared"), v.literal("deleted")),
    chunkCount: v.number(), byteLength: v.number(), digest: v.optional(v.string()), width: v.optional(v.number()), height: v.optional(v.number()), durationMs: v.optional(v.number()),
    reviewedBy: v.optional(v.string()), sharedAt: v.optional(v.number()), deletedAt: v.optional(v.number()), deletionReason: v.optional(v.union(v.literal("manual"), v.literal("expired"), v.literal("invalid"), v.literal("abandoned"))),
  }).index("by_team", ["teamId"]).index("by_team_run", ["teamId", "runId"]).index("by_team_report", ["teamId", "reportId"]),
  replayVideoChunks: defineTable({ videoId: v.id("replayVideos"), index: v.number(), storageId: v.id("_storage"), byteLength: v.number() }).index("by_video_index", ["videoId", "index"]),
  replayVideoReviews: defineTable({ videoId: v.id("replayVideos"), membershipId: v.id("memberships"), digest: v.string(), startedAt: v.number(), deliveredThrough: v.number() }).index("by_video_member", ["videoId", "membershipId"]),
  patchProposals: defineTable({
    teamId: v.id("teams"), runId: v.id("runs"), proposedBy: v.string(),
    baseCommit: v.string(), summary: v.string(), diff: v.string(),
    status: v.union(v.literal("pending_review"), v.literal("accepted"), v.literal("rejected")),
    reviewedBy: v.optional(v.string()), reviewedAt: v.optional(v.number()),
  }).index("by_team", ["teamId"]).index("by_team_run", ["teamId", "runId"]),
});
