import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { z } from "zod";
import { ArtifactDeliveryClient } from "../src/lib/factory/artifact-client";
import { describeWorkerArtifact, describeWorkerSubmission, prepareWorkerArtifact, reconcileWorkerArtifact, workerArtifactsRoot } from "../src/lib/factory/worker-artifact";
import { artifactStepSchema, ArtifactError } from "../src/lib/domain/worker-artifact";
import { teamIdSchema } from "../src/lib/domain/worker";

const argsSchema = z.tuple([z.enum(["--upload", "--reconcile"]), teamIdSchema, teamIdSchema, z.string().regex(/^(?:[0-9]|1[01])$/)]);
async function main() {
  const parsed = argsSchema.safeParse(process.argv.slice(2));
  if (!parsed.success || !stdin.isTTY || !stdout.isTTY) throw new ArtifactError("EXPLICIT_APPROVAL_REQUIRED");
  const [mode, teamId, runId, stepText] = parsed.data;
  const step = artifactStepSchema.parse(Number(stepText));
  const root = workerArtifactsRoot();
  const { digest } = mode === "--upload" ? await describeWorkerArtifact(root, runId, step) : await describeWorkerSubmission(root, runId, step, teamId);
  const client = new ArtifactDeliveryClient(process.env.NEXT_PUBLIC_APP_URL, process.env.REPRORELAY_ARTIFACT_API_ORIGIN, { teamId, runId, step, digest, purpose: mode === "--upload" ? "upload" : "reconcile" });
  const approval = client.approval();
  console.log(`Compare this public phrase in your signed-in workspace: ${approval.comparison}`);
  console.log(`Review the exact team, run, step and image fingerprint: ${approval.url}`);
  console.log(mode === "--upload" ? "Authorize only this screenshot for quarantine. Current admins/owners can inspect it; sharing requires a different reviewer." : "Authorize metadata-only reconciliation. This command cannot upload pixels or replay the original submission.");
  const terminal = createInterface({ input: stdin, output: stdout });
  try { await terminal.question("After approving in the app, press Enter to continue once, or Ctrl+C to stop: "); }
  finally { terminal.close(); }
  let status;
  if (mode === "--upload") {
    const context = await client.context();
    const prepared = await prepareWorkerArtifact(root, runId, context.plan, context.result, step);
    if (prepared.selection(teamId).digest !== digest) throw new ArtifactError("INVALID_ARTIFACT");
    status = await prepared.submit({ ...prepared.selection(teamId), authorizeQuarantine: true, acknowledgeAdminAccess: true }, client);
  } else status = await reconcileWorkerArtifact(root, runId, step, teamId, client);
  console.log(status ? `Artifact delivery confirmed (${status.state}). Evidence ID: ${status.evidenceId}. This is not a verified fix.` : "No delivery record is visible. This does not authorize another upload; inspect the exact run and resolve the original attempt.");
}
main().catch((error: unknown) => {
  const code = error instanceof ArtifactError ? error.code : "RECONCILE_REQUIRED";
  console.error(`Artifact handoff stopped (${code}).`);
  console.error("Use: bun run artifact:deliver --upload TEAM_ID RUN_ID ZERO_BASED_STEP, or --reconcile for an attempted submission. Check configuration and app authorization. After an uncertain upload, use reconciliation; never remove submission markers or repeat the upload.");
  process.exitCode = 1;
});
