import { execFileSync } from "node:child_process";
import { configurationSummary } from "../src/lib/config";

console.log("R's ReproRelay — local configuration check (no API calls or spending)");
console.table(configurationSummary());
try {
  const version = execFileSync("entire", ["version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  console.log(`Entire CLI: installed (${version.split("\n")[0].trim()}). Run entire status to verify repository hooks.`);
} catch { console.log("Entire CLI: not available on PATH"); }
console.log("Configured is NOT connected. WorkOS sign-in, Convex deployment, and an approved Anchor run require separate verification.");
