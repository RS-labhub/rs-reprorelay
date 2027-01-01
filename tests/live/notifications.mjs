// Real read-only acceptance. Credentials and ordinary session tokens stay in memory.
// No screenshots, traces, session exports, record IDs, user data or raw errors are logged.
import { chromium } from "playwright";
import { ConvexHttpClient } from "convex/browser";
import { decodeJwt } from "jose";
import { api } from "../../convex/_generated/api.js";

if (process.env.REPRORELAY_LIVE_NOTIFICATIONS_APPROVED !== "true") {
  console.error("Live notification acceptance requires approval to sign in with the existing test accounts and read current memberships and inboxes.");
  process.exit(2);
}

let browser;
let activePage;
let stage = "validate local test configuration";
const summary = { signInSubmissions: 0, signedInAccounts: 0, distinctIdentities: false, workspaceHttpStatus: null, availableMemberships: [], authorizedReads: 0, nonownerReads: 0, nonmemberDenials: 0, anonymousDenial: false, returnedItems: 0, inspectedIssues: 0, uiChecks: 0, reloadChecks: 0, mobileChecks: 0, pageErrors: 0, writes: 0 };
const requireCheck = condition => { if (!condition) throw new Error("Acceptance check did not pass"); };
const clientFor = token => new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL, {
  logger: false, auth: token,
  fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20_000) }),
});
async function denied(client, teamId, expected) {
  try { await client.query(api.notifications.list, { teamId }); }
  catch (error) { requireCheck(error?.data === expected); return; }
  throw new Error("Expected denial was not returned");
}
function validInbox(data, teamId) {
  requireCheck(data.teamId === teamId && typeof data.hasMore === "boolean" && typeof data.omitted === "boolean" && Array.isArray(data.entries) && data.entries.length <= 50);
  requireCheck(new Set(data.entries.map(entry => entry.id)).size === data.entries.length);
  requireCheck(new Set(data.entries.map(entry => entry.runId)).size === data.entries.length);
  requireCheck(data.entries.every(entry => typeof entry.id === "string" && typeof entry.runId === "string" && ["assertion_mismatch", "execution_failed", "cleanup_failed", "lease_expired"].includes(entry.kind) && typeof entry.read === "boolean" && typeof entry.reportTitle === "string" && typeof entry.targetName === "string" && Number.isFinite(entry.recordedAt)));
}

try {
  for (const account of [1, 2]) for (const field of ["EMAIL", "PASSWORD"]) {
    const variable = `WORKOS_WORKER_ACCOUNT${account}_${field}`;
    if (!process.env[variable]) { stage = `missing test variable ${variable}`; requireCheck(false); }
  }
  const origin = new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI).origin;
  requireCheck(origin === "http://localhost:3000");
  const backend = new URL(process.env.NEXT_PUBLIC_CONVEX_URL);
  requireCheck(backend.protocol === "https:" && backend.hostname.endsWith(".convex.cloud"));
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const sessions = [];
  for (const account of [1, 2]) {
    stage = `normal sign-in for test account ${account}`;
    const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block", viewport: { width: 1440, height: 1000 } });
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const applicationWrite = url.origin === origin && url.pathname.startsWith("/api/");
      const backendWrite = url.origin === backend.origin && url.pathname !== "/api/query";
      if (["GET", "HEAD"].includes(request.method()) || !applicationWrite && !backendWrite) return route.continue();
      summary.writes++;
      return route.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", () => { summary.pageErrors++; });
    activePage = page;
    page.setDefaultTimeout(20_000);
    let matchedBackend = false;
    let token;
    page.on("websocket", socket => { if (new URL(socket.url()).hostname === backend.hostname) matchedBackend = true; });
    // Prevent incidental profile confirmations or any other Convex mutation while browsing.
    await page.routeWebSocket(url => url.hostname === backend.hostname, socket => {
      matchedBackend = true;
      const server = socket.connectToServer();
      socket.onMessage(message => {
        let frame;
        try { frame = JSON.parse(String(message)); }
        catch { socket.close(); return; }
        if (frame.type === "Mutation" || frame.type === "Action") { summary.writes++; socket.close(); return; }
        if (frame.type === "Authenticate" && frame.tokenType === "User" && typeof frame.value === "string") token = frame.value;
        server.send(message);
      });
      server.onMessage(message => socket.send(message));
    });
    stage = `load normal sign-in form for test account ${account}`;
    await page.goto(`${origin}/sign-in`, { waitUntil: "domcontentloaded" });
    await page.getByRole("textbox", { name: "Email address", exact: true }).fill(process.env[`WORKOS_WORKER_ACCOUNT${account}_EMAIL`]);
    await page.getByLabel("Password", { exact: true }).fill(process.env[`WORKOS_WORKER_ACCOUNT${account}_PASSWORD`]);
    stage = `submit normal sign-in for test account ${account}`;
    summary.signInSubmissions++;
    await page.getByRole("button", { name: "Sign in with email", exact: true }).click();
    stage = `wait for signed-in workspace for test account ${account}`;
    await page.waitForURL(url => url.origin === origin && (url.pathname === "/app" || url.pathname === "/sign-in" && (url.searchParams.has("error") || url.searchParams.has("step"))), { timeout: 30_000 });
    requireCheck(new URL(page.url()).pathname === "/app");
    stage = `confirm authenticated membership response for test account ${account}`;
    const response = await context.request.get(`${origin}/api/workspace`, { timeout: 20_000, maxRetries: 0 });
    summary.workspaceHttpStatus = response.status();
    requireCheck(response.ok());
    const payload = await response.json();
    requireCheck(Array.isArray(payload.teams));
    const teams = payload.teams.filter(membership => membership?.team && ["owner", "admin", "developer", "viewer"].includes(membership.role));
    summary.availableMemberships.push(teams.length);
    stage = `require existing memberships for test account ${account}`;
    requireCheck(teams.length > 0);
    stage = `confirm connected workspace for test account ${account}`;
    await page.getByRole("button", { name: "Create team", exact: true }).waitFor();
    stage = `confirm matching browser backend for test account ${account}`;
    requireCheck(matchedBackend);
    stage = `confirm ordinary browser authentication for test account ${account}`;
    // Reuse only the browser's ordinary user authentication, never an admin token or identity override.
    requireCheck(token);
    // Decoding only compares identities; the real server and Convex validate authentication.
    const subject = decodeJwt(token).sub;
    requireCheck(typeof subject === "string" && subject.length > 0);
    const client = clientFor(token);
    stage = `confirm token-scoped current memberships for test account ${account}`;
    const currentTeams = await client.query(api.teams.mine, {});
    requireCheck(currentTeams.filter(membership => membership?.team).length === teams.length);
    requireCheck(teams.every(membership => currentTeams.some(current => current.team?._id === membership.team._id && current.role === membership.role)));
    sessions.push({ page, context, teams, subject, client });
    summary.signedInAccounts++;
  }
  stage = "confirm two distinct authenticated identities";
  requireCheck(sessions[0].subject !== sessions[1].subject);
  summary.distinctIdentities = true;

  stage = "real member and nonowner bounded notification queries";
  for (const session of sessions) {
    const candidates = [...session.teams].sort((a, b) => Number(a.role === "owner") - Number(b.role === "owner")).slice(0, 5);
    for (const membership of candidates) {
      const teamId = membership.team._id;
      const data = await session.client.query(api.notifications.list, { teamId });
      validInbox(data, teamId);
      summary.returnedItems += data.entries.length;
      summary.authorizedReads++;
      if (membership.role !== "owner") summary.nonownerReads++;
      for (const entry of data.entries.slice(0, 3)) {
        const detail = await session.client.query(api.runs.inspect, { teamId, runId: entry.runId });
        requireCheck(detail.run.teamId === teamId && detail.run.runId === entry.runId && detail.run.observation.kind === entry.kind);
        summary.inspectedIssues++;
      }
    }
    // A deep link does not consent to profile sharing for an unconfirmed direct grant.
    const membership = candidates.find(candidate => candidate.role === "owner") ?? candidates[0];
    stage = "verify signed-in notification panel";
    await session.page.goto(`${origin}/app?team=${encodeURIComponent(membership.team._id)}&tab=runs`, { waitUntil: "domcontentloaded" });
    const bell = session.page.getByRole("button", { name: "Notifications", exact: true });
    await bell.waitFor();
    await bell.click();
    const panel = session.page.locator(".notification-content");
    await panel.getByText(/unread in latest 50/).waitFor();
    requireCheck(await panel.getByRole("alert").count() === 0);
    const expectedInbox = await session.client.query(api.notifications.list, { teamId: membership.team._id });
    validInbox(expectedInbox, membership.team._id);
    requireCheck(await panel.getByRole("listitem").count() === expectedInbox.entries.length);
    summary.uiChecks++;
    stage = "verify installed notifications after real reload";
    await session.page.reload({ waitUntil: "domcontentloaded" });
    await bell.waitFor(); await bell.click();
    await panel.getByText(/unread in latest 50/).waitFor();
    requireCheck(await panel.getByRole("alert").count() === 0);
    summary.reloadChecks++;
    stage = "verify real mobile notification layout";
    await session.page.setViewportSize({ width: 390, height: 844 });
    requireCheck(await session.page.getByRole("combobox", { name: "Search workspace", exact: true }).count() === 0);
    const bounds = await panel.boundingBox();
    const navigation = await session.page.getByRole("button", { name: "Navigation", exact: true }).boundingBox();
    const bellBounds = await bell.boundingBox();
    requireCheck(bounds && bounds.width <= 320 && bounds.x >= 24 && bounds.x + bounds.width <= 366);
    requireCheck(navigation && bellBounds && bellBounds.x + bellBounds.width <= navigation.x);
    summary.mobileChecks++;
    await session.page.keyboard.press("Escape");
    requireCheck(await bell.getAttribute("aria-expanded") === "false");
  }

  stage = "real anonymous and nonmember denials";
  await denied(clientFor(), sessions[0].teams[0].team._id, "UNAUTHENTICATED");
  summary.anonymousDenial = true;
  for (const [member, outsider] of [[sessions[0], sessions[1]], [sessions[1], sessions[0]]]) {
    const foreign = member.teams.find(membership => !outsider.teams.some(own => own.team._id === membership.team._id));
    if (foreign) { await denied(outsider.client, foreign.team._id, "FORBIDDEN"); summary.nonmemberDenials++; }
  }
  stage = "require an existing authorized nonowner membership";
  requireCheck(summary.nonownerReads > 0);
  stage = "require an existing foreign-team membership boundary";
  requireCheck(summary.nonmemberDenials > 0);
  stage = "confirm no page errors or attempted application writes";
  requireCheck(summary.pageErrors === 0);
  requireCheck(summary.writes === 0);
  console.log(JSON.stringify({ result: "passed", ...summary, realRunOutcomesCreated: false, deliveryVerified: false, readStateWritesTested: false, workersEnabled: false }));
} catch {
  const current = activePage ? new URL(activePage.url()) : null;
  const signInState = current?.pathname === "/sign-in" ? current.searchParams.get("error") === "credentials" ? "credentials_rejected" : ["verify", "totp", "magic"].includes(current.searchParams.get("step")) ? "additional_verification_required" : "form_not_completed" : current?.pathname === "/app" ? "workspace_not_confirmed" : "page_unavailable";
  console.error(JSON.stringify({ result: "not verified", stage, signInState, ...summary, details: "withheld", automaticRetry: false }));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => { process.exitCode = 1; });
}
