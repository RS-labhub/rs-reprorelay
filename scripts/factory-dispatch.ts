import { LocalWorkerClient } from "../src/lib/factory/worker-client";
import { dispatchApprovedRuns, requireDispatchExecution } from "../src/lib/factory/worker-dispatch";
import { WorkerError } from "../src/lib/domain/worker";

async function main() {
  const policy = requireDispatchExecution(process.argv.slice(2), process.env);
  const client = new LocalWorkerClient(process.env.REPRORELAY_WORKER_ORIGIN);
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once("SIGINT", interrupt); process.once("SIGTERM", interrupt);
  try {
    const paired = await client.pair(({ comparison, approvalUrl }) => {
      console.log(`Compare this non-secret phrase with your own signed-in local browser: ${comparison}`);
      console.log(`Open Worker pairing: ${approvalUrl}`);
      console.log(`Review automatic dispatch for at most ${policy.maxRuns} paid browser sessions, each capped at three minutes, within this session's ten-minute maximum access window. Only independently approved plans in the explicitly selected team are eligible.`);
    }, controller.signal, undefined, policy);
    const [{ mastra }, { runWithAnchor }] = await Promise.all([import("../src/mastra"), import("../src/lib/factory/browser-runner")]);
    const count = await dispatchApprovedRuns(client, policy, paired.expiresAt, async plan => {
      const workflow = await mastra.getWorkflow("reproductionWorkflow").createRun();
      const planned = await workflow.start({ inputData: plan });
      if (planned.status !== "success") throw new WorkerError("INVALID_STATE");
      return planned.result;
    }, (plan, outputDir, signal, cleanup, lifecycle) => runWithAnchor(plan, outputDir, signal, cleanup, lifecycle), controller.signal);
    console.log(`Dispatch stopped after ${count} confirmed completed runs. Inspect recorded outcomes in Factory or Runs.`);
  } finally {
    process.removeListener("SIGINT", interrupt); process.removeListener("SIGTERM", interrupt);
    await client.revoke();
  }
}

main().catch((error: unknown) => {
  const code = error instanceof WorkerError ? error.code : "BACKEND_UNAVAILABLE";
  console.error(`Automatic dispatch stopped (${code}). Inspect run and vendor state before any new allowance. No automatic retry was made.`);
  process.exitCode = 1;
});
