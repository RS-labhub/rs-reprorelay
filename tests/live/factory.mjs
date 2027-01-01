// Read-only real-account acceptance. No captures, exports, raw errors or record identifiers.
import { chromium } from "playwright";
import { ConvexHttpClient } from "convex/browser";
import { decodeJwt } from "jose";
import { api } from "../../convex/_generated/api.js";

let browser;
let activePage;
let stage = "validate configuration";
const summary = { signedInAccounts: 0, signInSubmissions: 0, distinctIdentities: false, authorizedReads: 0, anonymousDenials: 0, foreignDenials: 0, uiChecks: 0, writes: 0, pageErrors: 0 };
const check = condition => { if (!condition) throw new Error("Acceptance check failed"); };
const functions = [api.targets.list, api.reports.list, api.runs.queue];
const clientFor = token => new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL, { logger: false, ...(token ? { auth: token } : {}), fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20_000) }) });
async function denied(client, teamId, code) {
  for (const query of functions) {
    try { await client.query(query, { teamId }); }
    catch (error) { check(error?.data === code); continue; }
    throw new Error("Expected denial missing");
  }
}

try {
  for (const account of [1, 2]) for (const field of ["EMAIL", "PASSWORD"]) {
    const name = `WORKOS_WORKER_ACCOUNT${account}_${field}`;
    if (!process.env[name]) { stage = `missing ${name}`; check(false); }
  }
  const origin = new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI).origin;
  const backend = new URL(process.env.NEXT_PUBLIC_CONVEX_URL);
  check(origin === "http://localhost:3000" && backend.protocol === "https:" && backend.hostname.endsWith(".convex.cloud"));
  stage = "open isolated Chrome contexts";
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const sessions = [];
  for (const account of [1, 2]) {
    const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block", viewport: { width: 1440, height: 1000 } });
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const appWrite = url.origin === origin && url.pathname.startsWith("/api/");
      const backendWrite = url.origin === backend.origin && url.pathname !== "/api/query";
      if (["GET", "HEAD"].includes(request.method()) || !appWrite && !backendWrite) return route.continue();
      summary.writes++; return route.abort();
    });
    const page = await context.newPage();
    activePage = page;
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(20_000);
    page.on("pageerror", () => { summary.pageErrors++; });
    let token;
    await page.routeWebSocket(url => url.hostname === backend.hostname, socket => {
      const server = socket.connectToServer();
      socket.onMessage(message => {
        let frame;
        try { frame = JSON.parse(String(message)); } catch { socket.close(); return; }
        if (["Mutation", "Action"].includes(frame.type)) { summary.writes++; socket.close(); return; }
        if (frame.type === "Authenticate" && frame.tokenType === "User" && typeof frame.value === "string") token = frame.value;
        server.send(message);
      });
      server.onMessage(message => socket.send(message));
    });
    stage = `normal sign-in for account ${account}`;
    await page.goto(`${origin}/sign-in`, { waitUntil: "domcontentloaded" });
    await page.getByRole("textbox", { name: "Email address", exact: true }).fill(process.env[`WORKOS_WORKER_ACCOUNT${account}_EMAIL`]);
    await page.getByLabel("Password", { exact: true }).fill(process.env[`WORKOS_WORKER_ACCOUNT${account}_PASSWORD`]);
    summary.signInSubmissions++;
    await page.getByRole("button", { name: "Sign in with email", exact: true }).click();
    await page.waitForURL(url => url.origin === origin && (url.pathname === "/app" || url.pathname === "/sign-in" && (url.searchParams.has("error") || url.searchParams.has("step"))), { timeout: 30_000 });
    check(new URL(page.url()).pathname === "/app");
    await page.getByRole("button", { name: "Create team", exact: true }).waitFor();
    check(token);
    const subject = decodeJwt(token).sub;
    check(typeof subject === "string");
    summary.signedInAccounts++;
    if (sessions.length) { check(sessions[0].subject !== subject); summary.distinctIdentities = true; }
    const client = clientFor(token);
    const memberships = (await client.query(api.teams.mine, {})).filter(item => item.team);
    // Only existing creator or previously confirmed/joined memberships can be opened without writes.
    let membership = memberships.find(item => item.team.createdBy === subject);
    for (const candidate of membership ? [] : memberships.slice(0, 5)) {
      const roster = await client.query(api.teams.members, { teamId: candidate.team._id });
      const own = roster.find(item => item.subject === subject && item.teamId === candidate.team._id);
      if (own && (own.joinedVia || own.profileConfirmed)) { membership = candidate; break; }
    }
    stage = `require an existing confirmed membership for account ${account}`;
    check(membership);
    const args = { teamId: membership.team._id };
    const [targets, reports, queue] = await Promise.all(functions.map(query => client.query(query, args)));
    check(targets.every(item => item.teamId === args.teamId) && reports.every(item => item.teamId === args.teamId));
    check([...queue.awaiting, ...queue.queued].every(item => item.teamId === args.teamId));
    summary.authorizedReads += 3;
    stage = `real Factory sidebar and records for account ${account}`;
    await page.goto(`${origin}/app?team=${encodeURIComponent(args.teamId)}`);
    await page.locator(".desktop-navigation").getByRole("link", { name: "Factory", exact: true }).click();
    await page.getByRole("heading", { name: "From report to verified result", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Pending handoffs", exact: true }).waitFor();
    const enabled = targets.filter(item => item.enabled).length;
    check(await page.getByText(`${enabled} enabled ${enabled === 1 ? "target" : "targets"} in the current target list.`, { exact: true }).count() === 1);
    check(await page.getByText(`${reports.length} ${reports.length === 1 ? "report" : "reports"} in the newest-100 window. Older reports may be outside this view.`, { exact: true }).count() === 1);
    check(await page.getByRole("button", { name: "Approve and queue", exact: true }).count() === 0);
    summary.uiChecks++;
    stage = `Factory URL persistence and reload for account ${account}`;
    await page.waitForURL(url => url.searchParams.get("tab") === "factory");
    await page.reload();
    await page.getByRole("heading", { name: "Pending handoffs", exact: true }).waitFor();
    summary.uiChecks++;
    stage = `Factory mobile navigation for account ${account}`;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Navigation", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
    await drawer.getByRole("link", { name: "Factory", exact: true }).click();
    check(!await drawer.isVisible());
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    summary.uiChecks++;
    sessions.push({ client, memberships, teamId: args.teamId, subject });
  }
  stage = "distinct identities and read authorization";
  check(sessions[0].subject !== sessions[1].subject);
  summary.distinctIdentities = true;
  await denied(clientFor(), sessions[0].teamId, "UNAUTHENTICATED");
  summary.anonymousDenials += 3;
  for (const [member, outsider] of [[sessions[0], sessions[1]], [sessions[1], sessions[0]]]) {
    if (!outsider.memberships.some(item => item.team._id === member.teamId)) {
      await denied(outsider.client, member.teamId, "FORBIDDEN"); summary.foreignDenials += 3;
    }
  }
  check(summary.writes === 0 && summary.pageErrors === 0);
  console.log(JSON.stringify({ result: "passed", ...summary, paidCalls: 0 }));
} catch {
  const state = activePage ? await activePage.evaluate(() => ({ pathname: location.pathname, factorySelected: new URLSearchParams(location.search).get("tab") === "factory", factoryHeading: Boolean(document.getElementById("factory-heading")), signInForm: Boolean(document.querySelector('form[action="/auth/start"]')), loading: Boolean(document.querySelector('[aria-busy="true"]')) })).catch(() => null) : null;
  console.error(JSON.stringify({ result: "not verified", stage, state, ...summary, details: "withheld", automaticRetry: false }));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => { process.exitCode = 1; });
}
