import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { failureCode, plan, role, runResult, runStatus } from "./validators";

export default defineSchema({
  teams: defineTable({ name: v.string(), createdBy: v.string() }),
  memberships: defineTable({ teamId: v.id("teams"), subject: v.string(), role })
    .index("by_subject", ["subject"])
    .index("by_team_subject", ["teamId", "subject"])
    .index("by_team_role", ["teamId", "role"]),
  targets: defineTable({ teamId: v.id("teams"), name: v.string(), origin: v.string(), enabled: v.boolean(), createdBy: v.string() })
    .index("by_team", ["teamId"])
    .index("by_team_origin", ["teamId", "origin"]),
  reports: defineTable({ teamId: v.id("teams"), targetId: v.id("targets"), title: v.string(), description: v.string(), createdBy: v.string() })
    .index("by_team", ["teamId"]),
  runs: defineTable({
    teamId: v.id("teams"), reportId: v.id("reports"), targetId: v.id("targets"),
    plan, status: runStatus, requestedBy: v.string(),
    approvedBy: v.optional(v.string()), approvedAt: v.optional(v.number()),
    claimedBy: v.optional(v.string()), leaseUntil: v.optional(v.number()),
    completedAt: v.optional(v.number()), result: v.optional(runResult), failureCode: v.optional(failureCode),
  }).index("by_team_status", ["teamId", "status"]).index("by_report", ["reportId"]),
  events: defineTable({ teamId: v.id("teams"), actor: v.string(), kind: v.string(), entityId: v.string(), at: v.number() })
    .index("by_team", ["teamId"]),
  patchProposals: defineTable({
    teamId: v.id("teams"), runId: v.id("runs"), proposedBy: v.string(),
    baseCommit: v.string(), summary: v.string(), diff: v.string(),
    status: v.union(v.literal("pending_review"), v.literal("accepted"), v.literal("rejected")),
    reviewedBy: v.optional(v.string()), reviewedAt: v.optional(v.number()),
  }).index("by_team", ["teamId"]),
});
