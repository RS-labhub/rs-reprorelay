import { z } from "zod";
import { planSchema, resultSchema } from "./plan";
import { artifactDigestSchema, artifactStepSchema } from "./worker-artifact";
import { teamIdSchema } from "./worker";

export const ARTIFACT_GRANT_TTL_MS = 10 * 60_000;
export const MAX_ARTIFACT_GRANTS_PER_RUN = 40;
export const artifactRequestSchema = z.object({
  teamId: teamIdSchema, runId: teamIdSchema, step: artifactStepSchema,
  digest: artifactDigestSchema, requestHash: artifactDigestSchema, purpose: z.enum(["upload", "reconcile"]),
}).strict();
export type ArtifactDeliveryRequest = z.infer<typeof artifactRequestSchema>;
export const artifactGrantSnapshotSchema = z.object({ state: z.enum(["unapproved", "ready", "used", "revoked"]), expiresAt: z.number().finite().nullable() }).strict();
export const artifactDeliveryContextSchema = artifactRequestSchema.extend({ expiresAt: z.number().finite(), plan: planSchema, result: resultSchema }).strict();

// This descriptor is public. The secret that proves possession never enters the browser or URL.
export function encodeArtifactRequest(input: ArtifactDeliveryRequest): string {
  return btoa(JSON.stringify(artifactRequestSchema.parse(input))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
export function decodeArtifactRequest(value: string): ArtifactDeliveryRequest {
  if (!/^[A-Za-z0-9_-]{1,1024}$/.test(value)) throw new Error("INVALID_ARTIFACT_REQUEST");
  return artifactRequestSchema.parse(JSON.parse(atob(value.replaceAll("-", "+").replaceAll("_", "/"))));
}
export function artifactComparison(requestHash: string): string {
  return artifactDigestSchema.parse(requestHash).slice(0, 12).toUpperCase().match(/.{4}/g)!.join("-");
}
