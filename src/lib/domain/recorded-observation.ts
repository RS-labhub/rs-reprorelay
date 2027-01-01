import { z } from "zod";
import { buildPlan, planSchema } from "./plan";
import { inspectObservation } from "./run-inspection";
import { recordedRunInputSchema, recordedObservationSummarySchema, type RecordedRunInput, type RecordedObservationSummary } from "./workflow-contracts";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const time = z.number().finite().nonnegative();
export const observationScopeSchema = z.object({ teamId: id, runId: id }).strict();
export type ObservationScope = z.infer<typeof observationScopeSchema>;
export const observationMemberSchema = z.object({ _id: id, _creationTime: time, teamId: id, subject: z.string().min(1).max(256), role: z.enum(["viewer", "developer", "admin", "owner"]) });
const recordSchema = z.object({
  _id: id, _creationTime: time, teamId: id, reportId: id, targetId: id,
  status: z.enum(["completed", "failed"]), plan: planSchema,
  result: z.unknown().optional(), failureCode: z.string().max(64).optional(),
  completedAt: time.optional(), requestedBy: z.string(), approvedBy: z.string().optional(), approvedAt: time.optional(),
  claimedBy: z.string().optional(), leaseUntil: time.optional(),
});
export const observationViewSchema = z.object({
  runId: id, teamId: id, status: z.enum(["completed", "failed"]), requestedAt: time, requestedBy: z.string(),
  approvedBy: z.string().nullable(), approvedAt: time.nullable(), claimedBy: z.string().nullable(), leaseUntil: time.nullable(), completedAt: time.nullable(),
  report: z.object({ title: z.string().max(160), description: z.string().max(4000) }),
  target: z.object({ name: z.string().max(80), origin: z.string(), enabled: z.boolean() }), plan: planSchema,
  observation: z.object({ kind: z.string(), assertions: z.unknown() }),
  progress: z.object({ stage: z.string(), at: time }).optional(), verificationSourceRunId: id.optional(),
});
export type ObservationView = z.infer<typeof observationViewSchema>;
export type AuthorizedObservationSource = { input: RecordedRunInput; view: ObservationView; member: z.infer<typeof observationMemberSchema>; snapshot: string; source: string; recordSource: string };

/** Exact bounded value comparison, not an authorization token or evidence attestation. */
export function observationSnapshot(value: unknown): string {
  const snapshot = JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
  if (!snapshot || snapshot.length > 24_000) throw new Error("Observation unavailable");
  return snapshot;
}

export function observationRecordSnapshot(record: unknown): string {
  return observationSnapshot(recordSchema.parse(record));
}

export function bindRecordedObservation(input: RecordedRunInput, output: unknown): RecordedObservationSummary {
  const summary = recordedObservationSummarySchema.parse(output);
  if (summary.status !== input.status) throw new Error("Observation unavailable");
  if (summary.status === "completed" && input.status === "completed") {
    if (observationSnapshot(summary.assertions) !== observationSnapshot(input.result.assertions)) throw new Error("Observation unavailable");
  } else if (summary.status === "failed" && input.status === "failed" && summary.observation !== input.failureCode) throw new Error("Observation unavailable");
  return summary;
}

/** inspect is the atomic membership-authorized Convex join; get independently supplies the recorded terminal fields. */
export function validateObservationSource(scope: ObservationScope, subject: string, source: { record: unknown; view: unknown; member: unknown }): AuthorizedObservationSource {
  const record = recordSchema.parse(source.record);
  const view = observationViewSchema.parse(source.view);
  const member = observationMemberSchema.parse(source.member);
  if (member.subject !== subject || member.teamId !== scope.teamId || record._id !== scope.runId || record.teamId !== scope.teamId || view.runId !== record._id || view.teamId !== record.teamId || view.status !== record.status || view.target.origin !== record.plan.origin) throw new Error("Observation unavailable");
  if (record.status === "failed" ? record.result !== undefined : record.failureCode !== undefined) throw new Error("Observation unavailable");
  const input = recordedRunInputSchema.parse(record.status === "completed" ? { version: 1, status: record.status, plan: record.plan, result: record.result } : { version: 1, status: record.status, plan: record.plan, failureCode: record.failureCode });
  if (observationSnapshot(record.plan) !== observationSnapshot(buildPlan(record.plan)) || observationSnapshot(record.plan) !== observationSnapshot(view.plan) || observationSnapshot(view.observation) !== observationSnapshot(inspectObservation(input)) ||
      view.requestedAt !== record._creationTime || view.requestedBy !== record.requestedBy || view.approvedBy !== (record.approvedBy ?? null) || view.approvedAt !== (record.approvedAt ?? null) || view.claimedBy !== (record.claimedBy ?? null) || view.leaseUntil !== (record.leaseUntil ?? null) || view.completedAt !== (record.completedAt ?? null)) throw new Error("Observation unavailable");
  return { input, view, member, snapshot: observationSnapshot({ record, view, member }), source: observationSnapshot(view), recordSource: observationRecordSnapshot(record) };
}

export const observationResponseSchema = z.object({
  state: z.literal("ready"), teamId: id, runId: id, membershipId: id,
  source: z.string().max(24_000), recordSource: z.string().max(24_000), summary: recordedObservationSummarySchema,
}).strict();
export type ObservationResponse = z.infer<typeof observationResponseSchema>;
