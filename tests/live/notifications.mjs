// Real read acceptance with separately approved exact-run state-change acceptance.
// No screenshots, traces, session exports, record IDs, user data or raw errors are logged.
import { chromium } from "playwright";
import { ConvexHttpClient } from "convex/browser";
import { decodeJwt } from "jose";
import { api } from "../../convex/_generated/api.js";
import { deliveryArguments, deliveryIssue, notificationWriteGate } from "./notification-acceptance.ts";

let mode;
try { mode = deliveryArguments(process.argv.slice(2), process.env); }
catch { console.error("Delivery configuration not authorized. Review docs/notifications.md before selecting the exact team/run and enabling notification state changes."); process.exit(2); }

if (process.env.REPRORELAY_LIVE_NOTIFICATIONS_APPROVED !== "true") {
  console.error("Live notification acceptance requires approval to sign in with the existing test accounts and read current memberships and inboxes.");
  process.exit(2);
}

// Bun loads ignored environment files in the parent.
// Older Windows Bun cannot create Playwright's browser pipes, so choose Node before any browser or sign-in.
// This is one runtime selection, never an authentication or execution retry.
if (process.versions.bun && process.platform === "win32") {
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const child = spawnSync("node", [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true, env: process.env });
  if (child.status === null && child.error) console.error("Local browser runtime returned no exit status; child execution is unverified.");
  process.exit(child.status ?? 1);
}

let browser;
let activePage;
let stage = "validate local test configuration";
const summary = { signInSubmissions: 0, signedInAccounts: 0, distinctIdentities: false, workspaceHttpStatus: null, availableMemberships: [], authorizedReads: 0, nonownerReads: 0, nonmemberDenials: 0, anonymousDenial: false, returnedItems: 0, inspectedIssues: 0, uiChecks: 0, reloadChecks: 0, mobileChecks: 0, pageErrors: 0, writes: 0, sharedTeamsChecked: 0, observedStoredIssues: 0, eligibleDeliveryRuns: 0, stateChangeSubmissions: 0, recipientWriteDenials: 0, deniedWriteSubmissions: 0, exactRunChecks: 0, stateReloadChecks: 0 };
const requireCheck = condition => { if (!condition) throw new Error("Acceptance check did not pass"); };
const clientFor = token => new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL, {
  logger: false, auth: token,
  fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(20_000) }),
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

async function evidenceFor(sessions, teamId, runId) {
  for (const session of sessions) {
    const memberships = await session.client.query(api.teams.mine, {});
    requireCheck(memberships.some(item => item.team?._id === teamId));
  }
  const run = await sessions[0].client.query(api.runs.get, { runId });
  requireCheck(run.teamId === teamId);
  const { report } = await sessions[0].client.query(api.reports.get, { reportId: run.reportId });
  const inspection = await sessions[0].client.query(api.runs.inspect, { teamId, runId });
  const inboxes = [];
  for (const session of sessions) {
    const inbox = await session.client.query(api.notifications.list, { teamId });
    validInbox(inbox, teamId);
    inboxes.push(inbox.entries);
  }
  return { teamId, runId, subjects: sessions.map(session => session.subject), run, report, inspection, inboxes };
}

async function deliveryPreflight(sessions) {
  const shared = sessions[0].teams.filter(item => sessions[1].teams.some(other => other.team._id === item.team._id));
  for (const membership of shared.slice(0, 5)) {
    const teamId = membership.team._id;
    const history = await sessions[0].client.query(api.runs.history, { teamId, status: "needs_attention" });
    requireCheck(history.teamId === teamId && history.status === "needs_attention" && Array.isArray(history.entries) && history.entries.length <= 50);
    summary.sharedTeamsChecked++;
    summary.observedStoredIssues += history.entries.length;
    for (const entry of history.entries.slice(0, 5)) {
      const evidence = await evidenceFor(sessions, teamId, entry.runId);
      try { deliveryIssue(evidence); }
      catch { continue; }
      summary.eligibleDeliveryRuns++;
    }
  }
  return { sharedTeamsOmitted: shared.length > 5, scanLimit: "five shared teams, five newest issues per team, newest-50 histories and inboxes" };
}

const notificationRow = (page, runId) => page.locator(".notification-row").filter({ has: page.locator(`a[href$="run=${encodeURIComponent(runId)}"]`) });
const outcomeLabels = { assertion_mismatch: "Assertion mismatch", execution_failed: "Execution failed", cleanup_failed: "Cleanup failed", lease_expired: "Lease expired (recorded)" };
async function openInbox(session, origin, teamId) {
  await session.page.goto(`${origin}/app?team=${encodeURIComponent(teamId)}&tab=runs`, { waitUntil: "domcontentloaded" });
  await session.page.getByRole("button", { name: "Notifications", exact: true }).click();
  await session.page.locator(".notification-content").getByText(/unread in latest 50/).waitFor();
}

async function verifyDelivery(sessions, origin, teamId, runId) {
  stage = "require genuine independently approved issue and both current unread recipients";
  const evidence = await evidenceFor(sessions, teamId, runId);
  const { kind, notificationIds } = deliveryIssue(evidence);
  summary.eligibleDeliveryRuns = 1;
  for (let index = 0; index < sessions.length; index++) {
    const session = sessions[index];
    const other = sessions[1 - index];
    const itemId = notificationIds[index];
    const initialOther = evidence.inboxes[1 - index].find(entry => entry.id === notificationIds[1 - index]);
    stage = `deny cross-recipient state change for test account ${index + 1}`;
    // This is an intentionally denied call, separately included in the approval scope.
    summary.deniedWriteSubmissions++;
    let denied = false;
    try { await session.client.mutation(api.notifications.setRead, { teamId, notificationId: notificationIds[1 - index], read: true }); }
    catch (error) { requireCheck(error?.data === "NOT_FOUND"); denied = true; }
    requireCheck(denied);
    summary.recipientWriteDenials++;

    stage = `verify exact-run navigation without implicit marking for test account ${index + 1}`;
    await session.page.setViewportSize({ width: 1440, height: 1000 });
    await openInbox(session, origin, teamId);
    const row = notificationRow(session.page, runId);
    requireCheck(await row.count() === 1);
    await row.getByRole("link").click();
    await session.page.getByRole("heading", { name: "Run details", exact: true }).waitFor();
    await session.page.waitForURL(url => url.searchParams.get("team") === teamId && url.searchParams.get("run") === runId);
    const detail = await session.client.query(api.runs.inspect, { teamId, runId });
    requireCheck(detail.run.runId === runId && detail.run.teamId === teamId && detail.run.observation.kind === kind);
    const outcome = session.page.locator(".run-observation [role=status]");
    await outcome.waitFor();
    requireCheck(await outcome.innerText() === outcomeLabels[kind]);
    let inbox = await session.client.query(api.notifications.list, { teamId });
    requireCheck(inbox.entries.find(entry => entry.id === itemId)?.read === false);
    summary.exactRunChecks++;

    await session.page.getByRole("button", { name: "Notifications", exact: true }).click();
    for (const read of [true, false]) {
      stage = `mark own notification ${read ? "read" : "unread"} and reload for test account ${index + 1}`;
      // One exact browser frame is permitted. A reconnect/replay or any unrelated write is blocked.
      session.writeGate.arm({ teamId, notificationId: itemId, read });
      await row.getByRole("button").click();
      await session.page.locator(".notification-content").getByText(read ? "Marked read." : "Marked unread.", { exact: true }).waitFor();
      await session.page.reload({ waitUntil: "domcontentloaded" });
      await session.page.getByRole("button", { name: "Notifications", exact: true }).click();
      await row.getByRole("button", { name: new RegExp(read ? " unread$" : " read$") }).waitFor();
      inbox = await session.client.query(api.notifications.list, { teamId });
      validInbox(inbox, teamId);
      const selected = inbox.entries.filter(entry => entry.runId === runId);
      requireCheck(selected.length === 1 && selected[0].id === itemId && selected[0].read === read);
      const otherInbox = await other.client.query(api.notifications.list, { teamId });
      requireCheck(otherInbox.entries.find(entry => entry.id === initialOther.id)?.read === initialOther.read);
      summary.stateReloadChecks++;
    }
  }
  requireCheck(summary.stateChangeSubmissions === 4 && summary.deniedWriteSubmissions === 2 && summary.recipientWriteDenials === 2 && summary.stateReloadChecks === 4 && summary.exactRunChecks === 2);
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
  stage = "open isolated Chrome browser";
  browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 20_000 });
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
    page.setDefaultNavigationTimeout(20_000);
    const writeGate = notificationWriteGate();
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
        if (frame.type === "Mutation" || frame.type === "Action") {
          if (!writeGate.allow(frame)) { summary.writes++; socket.close(); return; }
          summary.stateChangeSubmissions++;
        }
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
    sessions.push({ page, context, teams, subject, client, writeGate });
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
  let preflight;
  if (mode.mode === "preflight") {
    stage = "read-only delivery prerequisites in existing shared teams";
    preflight = await deliveryPreflight(sessions);
  } else if (mode.mode === "delivery") {
    await verifyDelivery(sessions, origin, mode.teamId, mode.runId);
  }
  stage = "confirm no page errors or unexpected application writes";
  requireCheck(summary.pageErrors === 0);
  requireCheck(summary.writes === 0);
  const blocked = mode.mode === "preflight" && summary.eligibleDeliveryRuns === 0;
  console.log(JSON.stringify({ result: blocked ? "blocked" : "passed", mode: mode.mode, ...(blocked ? { nextAction: "separately authorize a genuine issue-producing stored run, then approve exact-run notification state acceptance" } : {}), ...summary, ...preflight, realRunOutcomesCreated: false, deliveryVerified: mode.mode === "delivery", recipientRoleDeduplicationVerified: mode.mode === "delivery", readStateWritesTested: mode.mode === "delivery", membershipChangesTested: false, workersEnabled: false }));
  if (blocked) process.exitCode = 2;
} catch {
  const current = activePage ? new URL(activePage.url()) : null;
  const signInState = current?.pathname === "/sign-in" ? current.searchParams.get("error") === "credentials" ? "credentials_rejected" : ["verify", "totp", "magic"].includes(current.searchParams.get("step")) ? "additional_verification_required" : "form_not_completed" : current?.pathname === "/app" ? "workspace_not_confirmed" : "page_unavailable";
  console.error(JSON.stringify({ result: "not verified", stage, signInState, ...summary, details: "withheld", automaticRetry: false }));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => { process.exitCode = 1; });
}
