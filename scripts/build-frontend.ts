import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { frontendBuildAllowed } from "../src/lib/release/notification-readiness";

if (!frontendBuildAllowed(process.env)) {
  console.error("Hosted releases must use bun run release:build so the Convex backend and notification readiness are verified before the frontend is published.");
  process.exit(2);
}

const manifest = JSON.parse(readFileSync("package.json", "utf8")) as { scripts?: Record<string, string> };
if (manifest.scripts?.["recorder:build"]) execFileSync("bun", ["run", "recorder:build"], { stdio: "inherit", windowsHide: true });
execFileSync("bunx", ["--no-install", "next", "build"], { stdio: "inherit", windowsHide: true });
