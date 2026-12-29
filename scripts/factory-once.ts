import { resolve } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { mastra } from "../src/mastra";
import { runWithAnchor } from "../src/lib/factory/browser-runner";
import { AnchorError } from "../src/lib/integrations/anchor";

async function main() {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  const token = process.env.REPRORELAY_WORKER_TOKEN;
  const teamId = process.env.REPRORELAY_TEAM_ID;
  if (!url || !token || !teamId) throw new Error("Configure Convex URL, team ID, and a WorkOS worker access token in .env.local");
  if (process.env.REPRORELAY_ENABLE_ANCHOR !== "true" || !process.env.ANCHORBROWSER_API_KEY) {
    throw new Error("Anchor key and explicit paid execution opt-in are required before claiming a run");
  }
  if (!/^[a-zA-Z0-9]+$/.test(teamId)) throw new Error("Invalid team ID");
  const convex = new ConvexHttpClient(url);
  convex.setAuth(token);
  const run = await convex.mutation(api.runs.claimNext, { teamId: teamId as Id<"teams"> });
  if (!run) { console.log("No approved, enabled run is available."); return; }
  try {
    const workflow = await mastra.getWorkflow("reproductionWorkflow").createRun();
    const planned = await workflow.start({ inputData: run.plan });
    if (planned.status !== "success") throw new Error("Plan validation failed");
    const result = await runWithAnchor(planned.result, resolve("artifacts", run._id));
    await convex.mutation(api.runs.complete, { runId: run._id, result });
    console.log("Run completed. Assertion outcomes stored in Convex; screenshots remain private on this machine.");
  } catch (error) {
    const failureCode = error instanceof AnchorError ? error.code : "execution_failed";
    await convex.mutation(api.runs.fail, { runId: run._id, failureCode });
    // No vendor messages, URLs or tokens leave the process.
    throw new Error(`Run failed (${failureCode}). Check vendor session cleanup before requesting a retry.`);
  }
}

main().catch((error: unknown) => {
  // Only errors we create are safe; Convex/network errors may carry credentials or payloads.
  const known = error instanceof Error && /^(Configure Convex|Anchor key|Invalid team|Run failed)/.test(error.message);
  console.error(known ? (error as Error).message : "Factory could not finish. Check configuration, membership, approval and token expiry locally.");
  process.exitCode = 1;
});
