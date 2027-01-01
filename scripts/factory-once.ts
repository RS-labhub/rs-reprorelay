import { LocalWorkerClient } from "../src/lib/factory/worker-client";
import { executeWorkerOnce, requireWorkerExecution } from "../src/lib/factory/worker-once";
import { WorkerError } from "../src/lib/domain/worker";

async function main() {
  const execution = requireWorkerExecution(process.argv.slice(2), process.env);
  if (execution.recordVideo) { const { assertReplayRecorderAvailable } = await import("../src/lib/factory/worker-video"); assertReplayRecorderAvailable(); }
  const [{ validateApprovedPlan }, { runWithAnchor }] = await Promise.all([import("../src/mastra/invoke"), import("../src/lib/factory/browser-runner")]);
  const client = new LocalWorkerClient(process.env.REPRORELAY_WORKER_ORIGIN, fetch, execution.recordVideo === true);
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    const paired = await client.pair(({ comparison, approvalUrl, runId }) => {
      console.log(`Compare this non-secret pairing phrase in your signed-in local browser: ${comparison}`);
      console.log(`Open Worker pairing in your signed-in local workspace: ${approvalUrl}`);
      console.log("Compare the phrase and explicitly select a developer/admin/owner team. Approval lets this opted-in CLI continue toward one independently approved run.");
      if (runId) console.log(`Exact requested run ID: ${runId}. No other queued run can be selected by this handoff.`);
    }, controller.signal, execution.runId);
    console.log(`Approved team ID (REPRORELAY_TEAM_ID): ${paired.teamId}`);
    const status = await executeWorkerOnce({ claim: () => client.claim(), complete: result => client.complete(result), fail: code => client.fail(code), session: update => client.session(update), ...(execution.recordVideo ? { uploadVideo: (bytes: ArrayBuffer) => client.uploadVideo(bytes) } : {}) }, validateApprovedPlan, (plan, outputDir, signal, cleanup, lifecycle, recording) => runWithAnchor(plan, outputDir, signal, cleanup, lifecycle, recording), controller.signal);
    console.log(status === "empty" ? execution.runId ? "The selected run is unavailable or ineligible. No browser was started and no other run was selected." : "No approved, enabled run is available. No browser was started." : "Run completed. Assertion outcomes stored in Convex; screenshots remain private on this machine.");
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
    await client.revoke();
  }
}

main().catch((error: unknown) => {
  // No provider bodies, credentials, stack traces, or arbitrary error strings leave the process.
  const code = error instanceof WorkerError ? error.code : "BACKEND_UNAVAILABLE";
  console.error(`Factory stopped (${code}).`);
  console.error(code === "DISABLED" ? "Local broker configuration, Anchor key, paid-execution opt-in, and --execute are required before pairing. Do not enable paid execution without separate approval." : "Check local pairing, membership, token expiry, and run state. For uncertain claims/results or cleanup failures, inspect the exact run and vendor sessions before requesting a new approved run; do not retry blindly.");
  process.exitCode = 1;
});
