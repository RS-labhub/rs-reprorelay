// Read-only operator preflight. Never prints environment values or provider output.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

const required = [
  { name: "captures:context", kind: "Query", visibility: "public" },
  { name: "captures:configureTarget", kind: "Mutation", visibility: "public" },
  { name: "captures:save", kind: "Mutation", visibility: "public" },
  { name: "captures:remove", kind: "Mutation", visibility: "public" },
  { name: "captures:expire", kind: "Mutation", visibility: "internal" },
];
let stage = "validate existing development selection";
const summary = {
  developmentSelection: false,
  appReachable: false,
  matchingBackend: false,
  installedFunctionCount: 0,
  missingCaptureFunctions: [] as string[],
  invalidCaptureFunctions: [] as string[],
  missingAccountVariables: [] as string[],
  candidateSha256: "",
  recorderSha256: "",
  syncPerformed: false,
  applicationWrites: 0,
  signIns: 0,
};
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("Preflight check did not pass");
}

try {
  check(process.env.CONVEX_DEPLOYMENT?.startsWith("dev:"));
  check(!process.env.CONVEX_DEPLOY_KEY && !process.env.CONVEX_SELF_HOSTED_URL && !process.env.CONVEX_SELF_HOSTED_ADMIN_KEY);
  const backend = new URL(process.env.NEXT_PUBLIC_CONVEX_URL ?? "");
  check(backend.protocol === "https:" && backend.hostname.endsWith(".convex.cloud") && !backend.username && !backend.password && !backend.search && !backend.hash && backend.pathname === "/");
  check(new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI ?? "").origin === "http://localhost:3000");
  summary.developmentSelection = true;
  for (const account of [1, 2]) for (const field of ["EMAIL", "PASSWORD"]) {
    const name = `WORKOS_WORKER_ACCOUNT${account}_${field}`;
    if (!process.env[name]) summary.missingAccountVariables.push(name);
  }

  stage = "fingerprint local installation candidate";
  const digest = createHash("sha256");
  for (const directory of ["convex", "src/lib/domain"]) {
    const paths = (await readdir(directory, { recursive: true }))
      .map(file => `${directory}/${String(file).replaceAll("\\", "/")}`)
      .filter(file => file.endsWith(".ts"))
      .sort();
    for (const path of paths) digest.update(path).update("\0").update(await readFile(path)).update("\0");
  }
  summary.candidateSha256 = digest.digest("hex");
  summary.recorderSha256 = createHash("sha256").update(await readFile("public/reprorelay-recorder-v1.js")).digest("hex");

  stage = "read local application health";
  const response = await fetch("http://localhost:3000/api/health", { redirect: "error", signal: AbortSignal.timeout(10_000) });
  summary.appReachable = response.status === 200;
  await response.body?.cancel();
  check(summary.appReachable);

  stage = "read selected development function metadata";
  const output = execFileSync("bunx", ["--no-install", "convex", "function-spec"], {
    encoding: "utf8", timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  const metadata = JSON.parse(output) as { url?: string; functions?: { identifier: string; functionType: string; visibility?: { kind: string } }[] };
  check(typeof metadata.url === "string" && Array.isArray(metadata.functions));
  check(new URL(metadata.url).origin === backend.origin);
  summary.matchingBackend = true;
  summary.installedFunctionCount = metadata.functions.length;
  for (const contract of required) {
    const matches = metadata.functions.filter(fn => fn.identifier.replace(/\.js:/, ":") === contract.name);
    if (matches.length === 0) summary.missingCaptureFunctions.push(contract.name);
    else if (matches.length !== 1 || matches[0].functionType !== contract.kind || matches[0].visibility?.kind !== contract.visibility) summary.invalidCaptureFunctions.push(contract.name);
  }
  const ready = summary.missingCaptureFunctions.length === 0 && summary.invalidCaptureFunctions.length === 0 && summary.missingAccountVariables.length === 0;
  console.log(JSON.stringify({ result: ready ? "prerequisites present" : "blocked", ...summary, liveCaptureVerified: false }));
  if (!ready) process.exitCode = 1;
} catch (error) {
  const diagnostic = typeof error === "object" && error !== null && "stderr" in error ? String(error.stderr) : "";
  console.error(JSON.stringify({ result: "not verified", stage, providerRestriction: /suspend|risk.control|account.restrict/i.test(diagnostic), ...summary, details: "withheld", automaticRetry: false }));
  process.exitCode = 1;
}
