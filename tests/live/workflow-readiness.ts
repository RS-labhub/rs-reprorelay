// Bun-only, no-spend acceptance preflight. Never prints credentials, tokens, record IDs or raw errors.
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, type Browser } from "playwright";
import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { decodeJwt } from "jose";
import { api } from "../../convex/_generated/api";
import { checkPublicDns } from "../../src/lib/integrations/network-policy";
import { inspectDocManagerPage } from "./docmanager-readiness-checks";
import { docmanagerPlan, independentTeams, readinessRequestAllowed } from "./workflow-readiness-policy";

let stage = "configuration";
let browser: Browser | undefined;
const summary = {
  scope: "read-only stored-workflow readiness, no paid execution",
  checkedAt: new Date().toISOString(),
  result: "not verified",
  target: [] as Array<Awaited<ReturnType<typeof inspectDocManagerPage>>>,
  accounts: { signInSubmissions: 0, signedIn: 0, distinct: false, membershipCounts: [] as number[], sharedTeams: 0, independentTeams: 0, targetReads: 0, enabledTargetTeams: 0, blockedWrites: 0 },
  broker: "not checked",
  providerCalls: 0,
  applicationMutations: 0,
  blockers: [] as string[],
  automaticRetry: false,
};
const requireCheck = (condition: unknown) => { if (!condition) throw new Error("READINESS_NOT_VERIFIED"); };
const progress = () => console.log(JSON.stringify({ stage }));

async function targetReadiness() {
  stage = "public target DNS"; progress();
  await checkPublicDns(docmanagerPlan.origin);
  for (const path of ["/", "/login"] as const) {
    stage = path === "/" ? "public homepage rendering and hook" : "public login rendering and hook"; progress();
    const context = await browser!.newContext({ acceptDownloads: false, serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
    try {
      const result = await inspectDocManagerPage(context, path);
      summary.target.push(result);
      if (!result.ready) summary.blockers.push(path === "/" ? "homepage replay prerequisite missing" : "login replay prerequisite missing");
      console.log(JSON.stringify({ inspection: stage, ...result }));
    } finally { await context.close(); }
  }
}

async function accountReadiness() {
  for (const account of [1, 2]) for (const field of ["EMAIL", "PASSWORD"]) {
    const variable = `WORKOS_WORKER_ACCOUNT${account}_${field}`;
    if (!process.env[variable]) { stage = `missing variable ${variable}`; throw new Error("MISSING_VARIABLE"); }
  }
  const origin = new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI!).origin;
  requireCheck(origin === "http://localhost:3000");
  const backend = new URL(process.env.NEXT_PUBLIC_CONVEX_URL!);
  requireCheck(backend.protocol === "https:" && backend.hostname.endsWith(".convex.cloud"));
  type Memberships = FunctionReturnType<typeof api.teams.mine>;
  const sessions: Array<{ subject: string; teams: Memberships; client: ConvexHttpClient }> = [];
  for (const account of [1, 2]) {
    stage = `normal sign-in for existing test account ${account}`; progress();
    const context = await browser!.newContext({ acceptDownloads: false, serviceWorkers: "block" });
    try {
      let token: string | undefined;
      await context.route("**/*", route => {
        const request = route.request();
        if (readinessRequestAllowed(request.url(), request.method(), origin, backend.origin)) return route.continue();
        summary.accounts.blockedWrites++;
        return route.abort("blockedbyclient");
      });
      await context.routeWebSocket("**/*", socket => {
        if (new URL(socket.url()).hostname !== backend.hostname) { socket.close(); return; }
        const server = socket.connectToServer();
        socket.onMessage(message => {
          let frame;
          try { frame = JSON.parse(String(message)); } catch { socket.close(); return; }
          if (frame.type === "Mutation" || frame.type === "Action") { summary.accounts.blockedWrites++; socket.close(); return; }
          if (frame.type === "Authenticate" && frame.tokenType === "User" && typeof frame.value === "string") token = frame.value;
          server.send(message);
        });
        server.onMessage(message => socket.send(message));
      });
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      await page.goto(`${origin}/sign-in`, { waitUntil: "domcontentloaded" });
      await page.getByRole("textbox", { name: "Email address", exact: true }).fill(process.env[`WORKOS_WORKER_ACCOUNT${account}_EMAIL`]!);
      await page.getByLabel("Password", { exact: true }).fill(process.env[`WORKOS_WORKER_ACCOUNT${account}_PASSWORD`]!);
      summary.accounts.signInSubmissions++;
      await page.getByRole("button", { name: "Sign in with email", exact: true }).click();
      await page.waitForURL(url => url.origin === origin && (url.pathname === "/app" || url.pathname === "/sign-in" && (url.searchParams.has("error") || url.searchParams.has("step"))), { timeout: 30_000 });
      if (new URL(page.url()).pathname !== "/app") {
        stage = new URL(page.url()).searchParams.get("error") === "credentials" ? `account ${account} credentials rejected` : `account ${account} additional verification or sign-in action required`;
        throw new Error("SIGN_IN_NOT_COMPLETED");
      }
      await page.getByRole("button", { name: "Create team", exact: true }).waitFor();
      requireCheck(token);
      const subject = decodeJwt(token!).sub;
      requireCheck(subject);
      const client = new ConvexHttpClient(backend.origin, { auth: token, logger: false, fetch: (input, init) => {
        const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
        requireCheck(url.origin === backend.origin && url.pathname === "/api/query" && init?.method === "POST");
        return fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(20_000) });
      } });
      stage = `current database memberships for account ${account}`; progress();
      const teams = await client.query(api.teams.mine, {});
      summary.accounts.membershipCounts.push(teams.filter(row => row.team).length);
      summary.accounts.signedIn++;
      sessions.push({ subject: subject!, teams, client });
      if (account === 1) {
        stage = "read-only local broker availability"; progress();
        const response = await context.request.get(`${origin}/api/workspace/worker/pairing?requestId=AAAAAAAAAAAAAAAAAAAAAA`, { timeout: 20_000, maxRetries: 0, maxRedirects: 0 });
        const payload = await response.json().catch(() => null);
        summary.broker = response.status() === 404 && payload?.error === "DISABLED" ? "disabled" : response.status() === 410 && payload?.error === "PAIRING_UNAVAILABLE" ? "guard reachable, actual pairing and execution unverified" : "unverified";
      }
    } finally { await context.close(); }
  }
  const [first, second] = sessions;
  summary.accounts.distinct = first.subject !== second.subject;
  const shared = first.teams.filter(a => a.team && second.teams.some(b => b.team?._id === a.team!._id));
  summary.accounts.sharedTeams = shared.length;
  const eligible = independentTeams(first.subject, second.subject, first.teams, second.teams);
  summary.accounts.independentTeams = eligible.length;
  stage = "approved-target reads in up to five eligible shared teams"; progress();
  for (const id of eligible.slice(0, 5)) {
    const membership = first.teams.find(row => row.team?._id === id);
    const targets = await first.client.query(api.targets.list, { teamId: membership!.team!._id });
    summary.accounts.targetReads++;
    requireCheck(targets.every(target => target.teamId === id));
    if (targets.some(target => target.origin === docmanagerPlan.origin && target.enabled)) summary.accounts.enabledTargetTeams++;
  }
  if (!summary.accounts.distinct || !eligible.length) summary.blockers.push("no suitable independent identities in an existing shared team");
  if (!summary.accounts.enabledTargetTeams) summary.blockers.push("enabled DocManager target not found in inspected eligible teams");
  if (summary.broker !== "guard reachable, actual pairing and execution unverified") summary.blockers.push("local production executor not ready");
}

try {
  requireCheck(process.argv.length === 2);
  stage = "launch isolated local Chrome"; progress();
  browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 15_000 });
  try { await targetReadiness(); } catch { summary.blockers.push("public target readiness unverified"); }
  await accountReadiness();
  summary.result = summary.blockers.length ? "blocked" : "prerequisites observed, independent approval and paid authorization still required";
} catch {
  summary.blockers.push(stage);
  summary.result = "blocked";
} finally {
  await browser?.close().catch(() => { summary.blockers.push("local browser cleanup unverified"); summary.result = "blocked"; });
  await mkdir("artifacts/docmanager-preflight", { recursive: true });
  await writeFile("artifacts/docmanager-preflight/workflow-readiness.json", JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary));
  if (summary.result === "blocked") process.exitCode = 1;
}
