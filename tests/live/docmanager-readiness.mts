import { mkdir, writeFile } from "node:fs/promises";
import { chromium, type Browser } from "playwright";
import { checkPublicDns } from "../../src/lib/integrations/network-policy";
import { docManagerPlan, inspectDocManagerPage } from "./docmanager-readiness-checks";

const args = process.argv.slice(2);
let browser: Browser | undefined;
let stage = "arguments";
async function run() {
  if (args.length > 1 || args.length === 1 && args[0] !== "--check-public") throw new Error("INVALID_ARGUMENTS");
  if (!args.length) {
    console.log(JSON.stringify({ mode: "offline plan validation only", plan: docManagerPlan, targetRequests: 0, providerRequests: 0, storedWorkflowVerified: false }));
    return;
  }
  stage = "public DNS preflight";
  await checkPublicDns(docManagerPlan.origin);
  stage = "launch local Chrome";
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const pages = [];
  for (const path of ["/", "/login"] as const) {
    stage = path === "/" ? "homepage inspection" : "login inspection";
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false, viewport: { width: 1440, height: 900 } });
    try { pages.push(await inspectDocManagerPage(context, path)); }
    finally { await context.close(); }
  }
  const summary = {
    checkedAt: new Date().toISOString(),
    scope: "local Chrome public read-only readiness, not a stored workflow or cloud-browser diagnosis",
    pages,
    targetReady: pages.every(page => page.ready),
    providerRequests: 0,
    signInSubmissions: 0,
    storedWorkflowVerified: false,
    paidApprovalRequired: true,
    automaticRetry: false,
  };
  stage = "save sanitized readiness";
  await mkdir("artifacts/docmanager-preflight", { recursive: true });
  await writeFile("artifacts/docmanager-preflight/rendered-readiness.json", JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary));
  if (!summary.targetReady) process.exitCode = 1;
}
try { await run(); }
catch { console.error(JSON.stringify({ result: "readiness not verified", stage, details: "withheld", automaticRetry: false })); process.exitCode = 1; }
finally { await browser?.close(); }
