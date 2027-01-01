import { execFileSync } from "node:child_process";
import { coordinatedRelease } from "../src/lib/release/coordinated-release";

// Deployment credentials stay in this operator/hosting process, never browser code.
if (process.env.REPRORELAY_RELEASE_APPROVED !== "true" || !process.env.CONVEX_DEPLOY_KEY || !process.env.NEXT_PUBLIC_CONVEX_URL) {
  console.error("Release requires an approved reviewed source, REPRORELAY_RELEASE_APPROVED=true, a server-only CONVEX_DEPLOY_KEY and the intended NEXT_PUBLIC_CONVEX_URL. No deployment was started.");
  process.exit(2);
}
if (process.env.CONVEX_SELF_HOSTED_URL || process.env.CONVEX_SELF_HOSTED_ADMIN_KEY) {
  console.error("Release backend selection is not supported. No deployment was started.");
  process.exit(2);
}

let stage = "validate selected release backend";
try {
  await coordinatedRelease(process.env, async (args, environment) => {
    stage = args[0] === "deploy" ? "build frontend and deploy matching backend" : "verify selected backend contracts";
    console.log(`Release stage: ${stage}.`);
    return execFileSync("bunx", ["--no-install", "convex", ...args], { env: { ...environment, NODE_ENV: process.env.NODE_ENV ?? "production" }, encoding: "utf8", timeout: args[0] === "deploy" ? 600000 : 30000, maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  });
  console.log("Release build passed: matching Convex backend and public notification contracts are installed. The host can publish the frontend.");
} catch (error) {
  const diagnostic = typeof error === "object" && error !== null && "stderr" in error ? String(error.stderr) : "";
  const restricted = /suspend|risk.control|account.restrict/i.test(diagnostic);
  console.error(`Release stopped during ${stage}. ${restricted ? "Provider restriction reported; further calls stopped." : "Provider details withheld."} No automatic retry was made.`);
  process.exitCode = 1;
}
