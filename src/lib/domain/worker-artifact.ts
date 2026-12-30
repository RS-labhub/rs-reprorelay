import { z } from "zod";
import { MAX_EVIDENCE_BYTES } from "./evidence";
import { teamIdSchema } from "./worker";

export const artifactDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const artifactStepSchema = z.number().int().min(0).max(11);
export const captureHeaderSchema = z.object({ version: z.literal(1), runId: teamIdSchema, planDigest: artifactDigestSchema }).strict();
export const captureEntrySchema = z.object({
  version: z.literal(1), step: artifactStepSchema, byteLength: z.number().int().min(57).max(MAX_EVIDENCE_BYTES), digest: artifactDigestSchema,
}).strict();
export const artifactSelectionSchema = z.object({
  teamId: teamIdSchema, runId: teamIdSchema, step: artifactStepSchema, digest: artifactDigestSchema,
  authorizeQuarantine: z.literal(true), acknowledgeAdminAccess: z.literal(true),
}).strict();
export type ArtifactSelection = z.infer<typeof artifactSelectionSchema>;
export const handoffStatusSchema = z.object({
  teamId: teamIdSchema, runId: teamIdSchema, step: artifactStepSchema,
  evidenceId: teamIdSchema, state: z.enum(["quarantined", "shared", "deleted"]),
}).strict();
export type HandoffStatus = z.infer<typeof handoffStatusSchema>;
export const handoffJournalSchema = z.object({
  version: z.literal(1), teamId: teamIdSchema, runId: teamIdSchema, step: artifactStepSchema, digest: artifactDigestSchema,
}).strict();

export class ArtifactError extends Error {
  constructor(public readonly code: "INVALID_ARTIFACT" | "EXPLICIT_APPROVAL_REQUIRED" | "RECONCILE_REQUIRED") { super(code); }
}
