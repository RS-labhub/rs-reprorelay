// Interactive observation aid for disposable accounts on the existing local app.
// Explicit sign-in commands use designated environment credentials without recording them.
// Account changes, provider challenges and account creation remain manual.
import { createInterface } from "node:readline";
import { chromium } from "playwright";

if (process.env.REPRORELAY_LIVE_ACCOUNT_ACCEPTANCE_APPROVED !== "true") {
  console.log("ACCOUNT_ACCEPTANCE_APPROVAL_REQUIRED");
  process.exit(2);
}

const origin = "http://localhost:3000";
const lifetimeMs = 45 * 60 * 1000;
const timeoutMs = 10_000;
const commands = new Set(["status", "account", "sibling", "secondary", "signin-primary", "signin-secondary", "signed-out", "magic", "reset", "google", "github", "register", "case-status", "case-resend", "case-account", "quit"]);
const failureCodes = new Map(["credentials", "email", "password", "expired", "callback", "code", "wait", "start"].map(code => [code, code.toUpperCase()]));
const challengeCodes = new Map(["verify", "totp", "magic"].map(code => [code, code.toUpperCase()]));
const privateSelector = '.personal-settings, .team-row, .team-details, .section-team, [role="group"][aria-label="Selected team"]';
let browser;
let input;
let deadline;
let stopping = false;
let stage = "START";
let primary;
let sibling;
let secondary;
let activeCase;
const observations = new WeakMap();

const notice = label => console.log(label);
const observation = (label, value) => {
  if (typeof value === "boolean" || Number.isInteger(value) && value >= 100 && value <= 599) {
    console.log(`${label}=${value}`);
  }
};

async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  clearTimeout(deadline);
  input?.close();
  try {
    await browser?.close();
  } catch {
    notice("ACCOUNT_ACCEPTANCE_CLOSE_FAILED");
    code = 2;
  }
  process.exitCode = code;
}

async function openPage(context, path) {
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  page.setDefaultNavigationTimeout(timeoutMs);
  const events = {};
  observations.set(page, events);
  page.on("response", async response => {
    try {
      const url = new URL(response.url());
      if (url.origin === origin && url.pathname === "/auth/start" && response.request().method() === "POST") {
        const location = new URL(response.headers().location || "/", origin);
        const method = url.searchParams.get("method");
        if (url.searchParams.get("mode") === "sign-up" && method === "email") events.registrationSubmitted = true;
        if (method === "resend") events.resendAccepted = location.searchParams.get("resent") === "1";
        if (method === "verify") events.verificationReturnedToApp = location.origin === origin && location.pathname === "/app";
        if (method === "magic") events.magicReturnedToApp = location.origin === origin && location.pathname === "/app";
        if (method === "totp") events.totpReturnedToApp = location.origin === origin && location.pathname === "/app";
        if (method === "reset") events.resetRequested = location.searchParams.get("reset") === "sent";
        if (method === "password") events.resetCompleted = location.searchParams.get("reset") === "complete";
      }
      if (url.hostname === "api.workos.com" && url.pathname === "/client/graphql") {
        const payload = await response.json();
        if (payload.data?.me) {
          events.mfaEnabled = Boolean(payload.data.me.mfaEnabled);
          events.emailVerified = Boolean(payload.data.me.emailVerified);
          events.profileResolved = true;
        }
        if (payload.data?.authenticationSettings) events.mfaAllowed = Boolean(payload.data.authenticationSettings.mfaEnabled);
        for (const [key, value] of Object.entries(payload.data ?? {})) {
          if (["updatePassword", "verifyTotp", "removeMfaFactor", "confirmEmailChange"].includes(key) && value && typeof value === "object" && "__typename" in value) {
            const successes = { updatePassword: "PasswordUpdated", verifyTotp: "TotpVerified", removeMfaFactor: "MfaFactorRemoved", confirmEmailChange: "EmailChangeConfirmed" };
            events[`${key}Succeeded`] = value.__typename === successes[key];
          }
        }
      }
    } catch { /* Provider responses and errors never enter logs. */ }
  });
  await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" });
  return { page, observedPrivate: false };
}

async function beginCase(kind) {
  const isolated = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
  activeCase = await openPage(isolated, kind === "register" ? "/sign-up" : kind === "magic" ? "/sign-in?step=send-code" : kind === "reset" ? "/sign-in?step=reset" : "/sign-in");
  activeCase.kind = kind;
  if (kind === "magic" || kind === "reset") {
    const address = process.env[kind === "magic" ? "WORKOS_WORKER_ACCOUNT1_EMAIL" : "WORKOS_WORKER_ACCOUNT2_EMAIL"];
    if (!address) { notice("CASE_CREDENTIAL_UNAVAILABLE"); return; }
    await activeCase.page.getByLabel("Email address", { exact: true }).fill(address);
    await activeCase.page.getByRole("button", { name: kind === "magic" ? "Send code" : "Send reset link", exact: true }).click();
    await activeCase.page.waitForURL(url => url.origin === origin && (kind === "magic" ? url.searchParams.get("step") === "magic" : url.searchParams.get("reset") === "sent" || url.searchParams.has("error")));
  }
  if (kind === "google" || kind === "github") await activeCase.page.getByRole("button", { name: kind === "google" ? "Continue with Google" : "Continue with GitHub", exact: true }).click();
  await activeCase.page.bringToFront();
  notice(`CASE_${kind.toUpperCase()}_READY_FOR_OPERATOR`);
}

async function caseStatus() {
  if (!activeCase) return;
  const current = new URL(activeCase.page.url());
  observation("CASE.local_app", current.origin === origin);
  observation("CASE.returned_to_workspace", current.origin === origin && current.pathname === "/app");
  observation("CASE.reset_complete_notice", current.origin === origin && current.searchParams.get("reset") === "complete");
  await probe(activeCase.page.context(), "/account/session", "CASE_SESSION");
  for (const [key, value] of Object.entries(observations.get(activeCase.page) ?? {})) observation(`CASE.${key}`, value);
  await inspectSurface(activeCase, "CASE");
}

async function inspectSurface(tab, label) {
  if (!tab || tab.page.isClosed()) {
    observation(`${label}.tab_available`, false);
    return;
  }
  observation(`${label}.tab_available`, true);
  const local = new URL(tab.page.url()).origin === origin;
  observation(`${label}.local_app`, local);
  if (!local) return;
  const noTeams = await tab.page.getByRole("heading", { name: "No teams yet", exact: true }).isVisible();
  const chooser = await tab.page.getByRole("heading", { name: /^Choose (your team|an available team)$/ }).isVisible();
  const present = await tab.page.locator(privateSelector).count() > 0 || noTeams || chooser;
  const previouslyObserved = tab.observedPrivate;
  tab.observedPrivate ||= present;
  observation(`${label}.private_surface_previously_observed`, previouslyObserved);
  observation(`${label}.private_surface_present`, present);
  observation(`${label}.private_surface_removed`, previouslyObserved && !present);
  observation(`${label}.no_teams_visible`, noTeams);
  observation(`${label}.chooser_visible`, chooser);
  observation(`${label}.profile_heading_visible`, await tab.page.getByRole("heading", { name: "Profile", exact: true }).isVisible());
  observation(`${label}.security_heading_visible`, await tab.page.getByRole("heading", { name: "Security", exact: true }).isVisible());
  observation(`${label}.sessions_heading_visible`, await tab.page.getByRole("heading", { name: "Sessions", exact: true }).isVisible());
  observation(`${label}.widget_permission_error`, await tab.page.getByRole("heading", { name: "Incorrect permissions", exact: true }).first().isVisible());
}

async function probe(context, path, label, readTeams = false) {
  let response;
  try {
    response = await context.request.get(`${origin}${path}`, {
      maxRedirects: 0,
      maxRetries: 0,
      timeout: timeoutMs,
      failOnStatusCode: false,
      headers: { Accept: "application/json", "Cache-Control": "no-cache, no-store", Pragma: "no-cache" },
    });
    observation(`${label}.status`, response.status());
    if (readTeams && response.status() === 200) {
      const result = await response.json();
      const valid = result !== null && typeof result === "object" && Array.isArray(result.teams);
      observation(`${label}.teams_shape_valid`, valid);
      if (valid) {
        observation(`${label}.noTeams`, result.teams.length === 0);
        observation(`${label}.multipleTeams`, result.teams.length > 1);
      }
    }
    return response.status();
  } catch {
    notice(`${label}.PROBE_FAILED`);
  } finally {
    try {
      await response?.dispose();
    } catch {
      notice(`${label}.DISPOSE_FAILED`);
    }
  }
}

async function secondaryTab() {
  if (!secondary || secondary.page.isClosed()) {
    const isolated = await browser.newContext({ acceptDownloads: false, viewport: { width: 1440, height: 900 } });
    secondary = await openPage(isolated, "/sign-in");
  }
  return secondary;
}

function classifySignIn(tab, label) {
  try {
    const current = new URL(tab.page.url());
    if (current.origin !== origin || current.pathname !== "/sign-in") return;
    const failure = failureCodes.get(current.searchParams.get("error"));
    const challenge = challengeCodes.get(current.searchParams.get("step"));
    if (failure) notice(`${label}_FAILURE_${failure}`);
    if (challenge) notice(`${label}_CHALLENGE_${challenge}`);
  } catch {
    notice(`${label}_CLASSIFICATION_UNAVAILABLE`);
  }
}

async function signIn(tab, account) {
  const label = account === 1 ? "PRIMARY_SIGNIN" : "SECONDARY_SIGNIN";
  const email = account === 1 ? process.env.WORKOS_WORKER_ACCOUNT1_EMAIL : process.env.WORKOS_WORKER_ACCOUNT2_EMAIL;
  const password = account === 1 ? process.env.WORKOS_WORKER_ACCOUNT1_PASSWORD : process.env.WORKOS_WORKER_ACCOUNT2_PASSWORD;
  if (!email || !password) {
    notice(`${label}_CREDENTIALS_UNAVAILABLE`);
    return;
  }
  try {
    await tab.page.goto(`${origin}/sign-in`, { waitUntil: "domcontentloaded", timeout: 15_000 });
    const initial = new URL(tab.page.url());
    if (initial.origin !== origin || initial.pathname !== "/sign-in") {
      notice(`${label}_NOT_VERIFIED`);
      classifySignIn(tab, label);
      return;
    }
    if (await tab.page.getByRole("heading", { name: "You’re signed in", exact: true }).isVisible()) {
      notice(`${label}_EXISTING_SESSION_NOT_VERIFIED`);
      classifySignIn(tab, label);
      return;
    }
    await tab.page.getByLabel("Email address", { exact: true }).fill(email, { timeout: 15_000 });
    await tab.page.getByLabel("Password", { exact: true }).fill(password, { timeout: 15_000 });
    const settled = tab.page.waitForURL(url => url.origin === origin && (url.pathname === "/app" || url.pathname === "/sign-in" && url.search !== ""), {
      waitUntil: "domcontentloaded", timeout: 15_000,
    }).then(() => true, () => false);
    await tab.page.getByRole("button", { name: "Sign in with email", exact: true }).click({ timeout: 15_000 });
    await settled;
    const current = new URL(tab.page.url());
    const session = await probe(tab.page.context(), "/account/session", `${label}_SESSION`);
    if (session === 200 && current.origin === origin && current.pathname === "/app") {
      notice(`${label}_VERIFIED`);
      await inspectSurface(tab, account === 1 ? "PRIMARY" : "SECONDARY");
    } else if (current.origin === origin && current.pathname === "/sign-in" && ["verify", "totp", "magic"].includes(current.searchParams.get("step"))) {
      notice(`${label}_CHALLENGE_REQUIRED_NOT_VERIFIED`);
      classifySignIn(tab, label);
    } else {
      notice(`${label}_NOT_VERIFIED`);
      classifySignIn(tab, label);
    }
  } catch {
    notice(`${label}_NOT_VERIFIED`);
    classifySignIn(tab, label);
  }
}

async function status() {
  await probe(primary.page.context(), "/account/session", "PRIMARY_SESSION");
  await probe(primary.page.context(), "/api/workspace", "PRIMARY_WORKSPACE", true);
  await inspectSurface(primary, "PRIMARY");
  if (sibling) await inspectSurface(sibling, "SIBLING");
  if (secondary) {
    await probe(secondary.page.context(), "/account/session", "SECONDARY_SESSION");
    await probe(secondary.page.context(), "/api/workspace", "SECONDARY_WORKSPACE", true);
    await inspectSurface(secondary, "SECONDARY");
  }
}

async function signedOut() {
  // Observe mounted tabs before any navigation can erase a stale private surface.
  await inspectSurface(primary, "PRIMARY");
  if (sibling) await inspectSurface(sibling, "SIBLING");
  if (secondary) await inspectSurface(secondary, "SECONDARY");
  await probe(primary.page.context(), "/account/session", "PRIMARY_SESSION");
  await probe(primary.page.context(), "/api/workspace", "PRIMARY_WORKSPACE");
  const anonymous = await browser.newContext({ acceptDownloads: false });
  try {
    await probe(anonymous, "/account/session", "ANONYMOUS_SESSION");
    await probe(anonymous, "/api/workspace", "ANONYMOUS_WORKSPACE");
    await probe(anonymous, "/account", "ANONYMOUS_ACCOUNT_ROUTE");
    await probe(anonymous, "/app", "ANONYMOUS_APP_ROUTE");
  } finally {
    await anonymous.close();
  }
}

process.once("SIGINT", () => { notice("ACCOUNT_ACCEPTANCE_INTERRUPTED"); void stop(); });
process.once("SIGTERM", () => { notice("ACCOUNT_ACCEPTANCE_INTERRUPTED"); void stop(); });

try {
  deadline = setTimeout(() => {
    notice("ACCOUNT_ACCEPTANCE_TIME_LIMIT_REACHED");
    void stop(2);
  }, lifetimeMs);
  stage = "BROWSER";
  browser = await chromium.launch({ channel: "chrome", headless: false, timeout: timeoutMs });
  if (stopping) {
    await browser.close();
    throw new Error();
  }
  const context = await browser.newContext({ acceptDownloads: false, viewport: { width: 1440, height: 900 } });
  stage = "PRIMARY_PAGE";
  primary = await openPage(context, "/sign-in");
  notice("ACCOUNT_ACCEPTANCE_READY");
  notice("ACCOUNT_CHANGES_AND_CHALLENGES_REQUIRE_MANUAL_INTERACTION");
  notice("COMMANDS: status account sibling secondary signin-primary signin-secondary signed-out magic reset google github register case-status case-resend case-account quit");
  input = createInterface({ input: process.stdin, terminal: false });
  for await (const raw of input) {
    if (stopping) break;
    const command = raw.trim();
    if (!commands.has(command)) {
      notice("ACCOUNT_ACCEPTANCE_UNKNOWN_COMMAND");
      continue;
    }
    if (command === "quit") break;
    stage = command.replaceAll("-", "_").toUpperCase();
    try {
      if (command === "status") await status();
      if (command === "account") {
        await primary.page.goto(`${origin}/account`, { waitUntil: "domcontentloaded" });
        await inspectSurface(primary, "PRIMARY");
      }
      if (command === "sibling") {
        if (!sibling || sibling.page.isClosed()) sibling = await openPage(context, "/app");
        else await sibling.page.bringToFront();
        await inspectSurface(sibling, "SIBLING");
      }
      if (command === "secondary") {
        await (await secondaryTab()).page.bringToFront();
        notice("SECONDARY_CONTEXT_READY");
      }
      if (command === "signin-primary") await signIn(primary, 1);
      if (command === "signin-secondary") await signIn(await secondaryTab(), 2);
      if (command === "signed-out") await signedOut();
      if (["magic", "reset", "google", "github", "register"].includes(command)) await beginCase(command);
      if (command === "case-status") await caseStatus();
      if (command === "case-resend" && activeCase) {
        await activeCase.page.getByRole("button", { name: "Resend code", exact: true }).click();
        await activeCase.page.waitForURL(url => url.origin === origin && (url.searchParams.get("resent") === "1" || url.searchParams.has("error")));
        await caseStatus();
      }
      if (command === "case-account" && activeCase) {
        await activeCase.page.goto(`${origin}/account`, { waitUntil: "domcontentloaded" });
        await caseStatus();
      }
      notice(`ACCOUNT_ACCEPTANCE_${stage}_COMPLETE`);
    } catch {
      if (!stopping) notice(`ACCOUNT_ACCEPTANCE_${stage}_FAILED`);
    }
  }
} catch {
  if (!stopping) notice(`ACCOUNT_ACCEPTANCE_${stage}_FAILED`);
  process.exitCode = 2;
} finally {
  await stop(process.exitCode ?? 0);
}
