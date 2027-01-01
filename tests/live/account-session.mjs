// Authorized localhost acceptance with designated disposable accounts.
// Secrets, provider payloads, identities and session IDs remain only in memory.
// No screenshots, tracing, storage exports or account deletion.
// Invitation mode creates and revokes one grant on the existing isolated test team.
import { chromium } from "playwright";
import { createHash, randomBytes } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api.js";

if (process.env.REPRORELAY_LIVE_ACCOUNT_ACCEPTANCE_APPROVED !== "true") {
  console.log("ACCOUNT_ACCEPTANCE_APPROVAL_REQUIRED");
  process.exit(2);
}

const origin = "http://localhost:3000";
const onboardingOnly = process.argv.includes("--onboarding");
const passwordOnly = process.argv.includes("--password");
const invitationsOnly = process.argv.includes("--invitations");
const invalidInvitation = "0".repeat(64);
const contextTokens = new WeakMap();
let backend;
const summary = {};
let browser;
let stage = "configuration";
let halted = false;
let allowedProfile;
let allowedRevocation;
let allowedPassword;
let testInvitation;
const checks = (condition) => {
  if (!condition) throw new Error("Acceptance assertion failed");
};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(predicate, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (halted) throw new Error("Provider restriction detected");
    if (await predicate()) return;
    await pause(250);
  }
  checks(false);
}

async function session(context) {
  const response = await context.request.get(`${origin}/account/session`, {
    timeout: 20_000,
    maxRetries: 0,
    maxRedirects: 0,
  });
  const status = response.status();
  const noStore =
    response.headers()["cache-control"]?.includes("no-store") === true;
  let id;
  if (status === 200) id = (await response.json()).sessionId;
  await response.dispose();
  return { status, id, noStore };
}

async function createContext() {
  const context = await browser.newContext({
    acceptDownloads: false,
    serviceWorkers: "block",
    viewport: { width: 1440, height: 900 },
  });
  await context.route("**/*", (route) => {
    if (halted) return route.abort();
    const request = route.request();
    const url = new URL(request.url());
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      if (
        (url.origin === origin && url.pathname.startsWith("/api/")) ||
        (url.hostname === backend && url.pathname !== "/api/query")
      ) {
        summary.blockedApplicationWrite = true;
        return route.abort();
      }
      if (
        url.hostname === "api.workos.com" &&
        url.pathname === "/client/graphql"
      ) {
        const body = request.postDataJSON();
        if (/^mutation\b/.test(body.query.trim())) {
          const operation =
            body.operationName ?? /mutation\s+(\w+)/.exec(body.query)?.[1];
          const input = body.variables?.input;
          const profile =
            operation === "UpdateProfile" &&
            allowedProfile &&
            input?.firstName === allowedProfile.firstName &&
            input?.lastName === allowedProfile.lastName;
          const revoke =
            operation === "RevokeSession" &&
            allowedRevocation &&
            input?.sessionId === allowedRevocation;
          const password =
            operation === "UpdatePassword" &&
            allowedPassword &&
            input?.currentPassword === allowedPassword.currentPassword &&
            input?.newPassword === allowedPassword.newPassword;
          if (!profile && !revoke && !password) {
            summary.blockedProviderWrite = true;
            return route.abort();
          }
          if (profile) allowedProfile = undefined;
          if (revoke) allowedRevocation = undefined;
          if (password) allowedPassword = undefined;
          if (password)
            summary.passwordWriteSubmissions =
              (summary.passwordWriteSubmissions ?? 0) + 1;
        }
      }
    }
    return route.continue();
  });
  await context.routeWebSocket(
    (url) => url.hostname === backend,
    (socket) => {
      const server = socket.connectToServer();
      const inspectionRequests = new Set();
      socket.onMessage((message) => {
        let frame;
        try {
          frame = JSON.parse(String(message));
        } catch {
          socket.close();
          return;
        }
        if (frame.type === "Mutation" || frame.type === "Action") {
          if (
            onboardingOnly &&
            frame.type === "Mutation" &&
            frame.udfPath === "invitations:inspect" &&
            frame.args?.[0]?.token === invalidInvitation &&
            !summary.invalidInvitationInspections
          ) {
            summary.invalidInvitationInspections = 1;
            server.send(message);
            return;
          }
          if (
            invitationsOnly &&
            frame.type === "Mutation" &&
            frame.udfPath === "invitations:inspect" &&
            frame.args?.[0]?.token === testInvitation &&
            (summary.invitationInspections ?? 0) < 2
          ) {
            summary.invitationInspections =
              (summary.invitationInspections ?? 0) + 1;
            inspectionRequests.add(frame.requestId);
            server.send(message);
            return;
          }
          summary.blockedApplicationWrite = true;
          socket.close();
          return;
        }
        if (frame.type === "Authenticate" && frame.tokenType === "User")
          contextTokens.set(context, frame.value);
        server.send(message);
      });
      server.onMessage((message) => {
        try {
          const frame = JSON.parse(String(message));
          if (
            frame.type === "MutationResponse" &&
            inspectionRequests.has(frame.requestId)
          ) {
            summary.invitationInspectSucceeded = frame.success === true;
            if (frame.success) {
              summary.invitationAlreadyMember =
                frame.result?.alreadyMember === true;
              summary.invitationPreviewAlreadyExpired =
                frame.result?.expiresAt <= Date.now();
            } else if (
              [
                "INVITATION_UNAVAILABLE",
                "UNAUTHENTICATED",
                "FORBIDDEN",
              ].includes(frame.errorData)
            )
              summary.invitationInspectDenial = frame.errorData;
          }
        } catch {
          /* Never log backend frames or private invitation data. */
        }
        socket.send(message);
      });
    },
  );
  return context;
}

async function pageFor(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.setDefaultNavigationTimeout(30_000);
  const observed = {
    page,
    context,
    me: undefined,
    sessions: undefined,
    profileUpdates: 0,
    passwordUpdates: 0,
    revocations: 0,
    providerErrors: false,
  };
  page.on("response", async (response) => {
    try {
      const url = new URL(response.url());
      if (
        url.hostname !== "api.workos.com" ||
        url.pathname !== "/client/graphql"
      )
        return;
      const result = await response.json();
      if (result.errors?.length) observed.providerErrors = true;
      if (
        result.errors?.some((error) =>
          [
            "account_suspended",
            "risk_control_restriction",
            "suspended",
          ].includes(error.extensions?.code),
        )
      )
        halted = true;
      if (result.data?.me) observed.me = result.data.me;
      if (result.data?.authenticationSettings)
        observed.settings = result.data.authenticationSettings;
      if (Array.isArray(result.data?.sessions))
        observed.sessions = result.data.sessions;
      if (result.data?.updateProfile?.__typename === "ProfileUpdated")
        observed.profileUpdates++;
      if (result.data?.revokeSession?.__typename === "SessionRevoked")
        observed.revocations++;
      if (result.data?.updatePassword?.__typename === "PasswordUpdated")
        observed.passwordUpdates++;
    } catch {
      /* Do not log provider payloads or transport errors. */
    }
  });
  return observed;
}

async function signIn(
  account,
  password = process.env[`WORKOS_WORKER_ACCOUNT${account}_PASSWORD`],
) {
  stage = `load normal sign-in for test account ${account}`;
  const tab = await pageFor(await createContext());
  await tab.page.goto(`${origin}/sign-in`, { waitUntil: "domcontentloaded" });
  await tab.page
    .getByLabel("Email address", { exact: true })
    .fill(process.env[`WORKOS_WORKER_ACCOUNT${account}_EMAIL`]);
  await tab.page.getByLabel("Password", { exact: true }).fill(password);
  summary.signInSubmissions = (summary.signInSubmissions ?? 0) + 1;
  stage = `submit normal sign-in for test account ${account}`;
  await tab.page
    .getByRole("button", { name: "Sign in with email", exact: true })
    .click();
  await tab.page.waitForURL(
    (url) =>
      url.origin === origin &&
      (url.pathname === "/app" ||
        (url.pathname === "/sign-in" && url.search !== "")),
  );
  const returned = new URL(tab.page.url());
  if (returned.pathname !== "/app") {
    const error = returned.searchParams.get("error");
    summary.signInFailure = [
      "credentials",
      "start",
      "expired",
      "callback",
    ].includes(error)
      ? error
      : "other";
    summary.signInChallengeRequired = returned.searchParams.has("step");
  }
  checks(returned.pathname === "/app");
  stage = `check real session for test account ${account}`;
  const result = await session(tab.context);
  summary.latestSessionStatus = result.status;
  checks(result.status === 200 && result.id && result.noStore);
  tab.sessionId = result.id;
  stage = `wait for returning workspace for test account ${account}`;
  await tab.page
    .getByRole("button", { name: "Create team", exact: true })
    .waitFor();
  return tab;
}

async function account(tab) {
  tab.me = undefined;
  tab.sessions = undefined;
  await tab.page.goto(`${origin}/account`, { waitUntil: "domcontentloaded" });
  await tab.page
    .getByRole("heading", { name: "Account settings", exact: true })
    .waitFor();
  await until(() => (tab.me && tab.sessions) || tab.providerErrors);
  checks(tab.me && tab.sessions && !tab.providerErrors);
  checks(
    await tab.page
      .getByRole("region", { name: "Profile", exact: true })
      .getByLabel("Full name", { exact: true })
      .getByRole("button", { name: "Edit", exact: true })
      .isVisible(),
  );
}

async function editName(tab, firstName, lastName) {
  await tab.page
    .getByRole("region", { name: "Profile", exact: true })
    .getByLabel("Full name", { exact: true })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  const dialog = tab.page.getByRole("dialog", {
    name: "Edit name",
    exact: true,
  });
  await dialog.getByLabel("First name", { exact: true }).fill(firstName);
  await dialog.getByLabel("Last name", { exact: true }).fill(lastName);
  const before = tab.profileUpdates;
  allowedProfile = { firstName, lastName };
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await until(() => tab.profileUpdates === before + 1 || tab.providerErrors);
  checks(tab.profileUpdates === before + 1);
  await dialog.waitFor({ state: "hidden" });
  await account(tab);
  checks(
    tab.me.firstName === firstName && (tab.me.lastName ?? "") === lastName,
  );
}

async function changePassword(tab, currentPassword, newPassword) {
  await tab.page
    .getByRole("region", { name: "Security", exact: true })
    .getByRole("button", { name: "Change", exact: true })
    .click();
  const dialog = tab.page.getByRole("dialog", {
    name: "Change Password",
    exact: true,
  });
  await dialog
    .getByLabel("Enter your current password", { exact: true })
    .fill(currentPassword);
  await dialog
    .getByLabel("Enter your new password", { exact: true })
    .fill(newPassword);
  await dialog
    .getByLabel("Confirm your new password", { exact: true })
    .fill(newPassword);
  const before = tab.passwordUpdates;
  allowedPassword = { currentPassword, newPassword };
  await dialog
    .getByRole("button", { name: "Change password", exact: true })
    .click();
  await until(() => tab.passwordUpdates === before + 1 || tab.providerErrors);
  checks(tab.passwordUpdates === before + 1);
  await dialog.waitFor({ state: "hidden" });
}

async function invitations(primary) {
  const secondary = await signIn(2);
  const clientFor = (tab) => {
    const token = contextTokens.get(tab.context);
    checks(typeof token === "string" && token.length > 0);
    return new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL, {
      logger: false,
      auth: token,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(20_000) }),
    });
  };
  const owner = clientFor(primary);
  const recipient = clientFor(secondary);
  const ownerTeams = await owner.query(api.teams.mine, {});
  const before = await recipient.query(api.teams.mine, {});
  const membership = ownerTeams.find(
    (item) =>
      item.role === "owner" &&
      item.team?.name.startsWith("Rename acceptance ") &&
      !before.some((other) => other.team?._id === item.team._id),
  );
  checks(membership?.team);
  const team = membership.team;
  testInvitation = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(testInvitation).digest("hex");
  let created;
  let revokeAttempted = false;
  try {
    stage = "create one viewer invitation on the existing isolated test team";
    created = await owner.mutation(api.invitations.create, {
      teamId: team._id,
      tokenHash,
      role: "viewer",
      grantReviewed: true,
    });
    summary.testInvitationCreated = true;
    const pending = await owner.query(api.invitations.list, {
      teamId: team._id,
    });
    checks(
      pending.some(
        (item) =>
          item.invitationId === created.invitationId &&
          item.state === "pending" &&
          item.role === "viewer",
      ),
    );
    stage = "preview a pending invitation as the independent recipient";
    await secondary.page.goto(`${origin}/join#${testInvitation}`, {
      waitUntil: "domcontentloaded",
    });
    await until(() =>
      secondary.page
        .getByLabel("Private invitation link or code", { exact: true })
        .isEnabled(),
    );
    await secondary.page
      .getByRole("button", { name: "Review invitation", exact: true })
      .click();
    await secondary.page
      .getByRole("heading", { name: team.name, exact: true })
      .waitFor();
    checks(
      (await secondary.page
        .locator(".invitation-preview .invite-role")
        .textContent()) === "viewer",
    );
    checks(
      await secondary.page
        .getByRole("button", { name: "Join this team", exact: true })
        .isDisabled(),
    );
    checks(new URL(secondary.page.url()).hash === "");
    summary.pendingInvitationPreview = true;
    summary.invitationReviewRequired = true;
    stage = "revoke the created test invitation without accepting membership";
    revokeAttempted = true;
    await owner.mutation(api.invitations.revoke, {
      teamId: team._id,
      invitationId: created.invitationId,
    });
    summary.testInvitationRevoked = true;
    const revoked = await owner.query(api.invitations.list, {
      teamId: team._id,
    });
    checks(
      revoked.some(
        (item) =>
          item.invitationId === created.invitationId &&
          item.state === "revoked",
      ),
    );
    stage = "reject the revoked invitation through the normal join form";
    await secondary.page.goto(`${origin}/join#${testInvitation}`, {
      waitUntil: "domcontentloaded",
    });
    await until(() =>
      secondary.page
        .getByLabel("Private invitation link or code", { exact: true })
        .isEnabled(),
    );
    await secondary.page
      .getByRole("button", { name: "Review invitation", exact: true })
      .click();
    await secondary.page
      .getByText(
        "This invitation is unavailable, expired, revoked or already used. Ask a team owner for a new one.",
        { exact: true },
      )
      .waitFor();
    summary.revokedInvitationDenied = true;
    const after = await recipient.query(api.teams.mine, {});
    checks(
      before.length === after.length &&
        before.every((item) =>
          after.some(
            (other) =>
              other.team?._id === item.team?._id && other.role === item.role,
          ),
        ),
    );
    summary.invitationMembershipsUnchanged = true;
    checks(
      summary.invitationInspections === 2 &&
        !summary.blockedApplicationWrite &&
        !summary.blockedProviderWrite,
    );
  } finally {
    if (created && !revokeAttempted) {
      summary.invitationFailureStage = stage;
      summary.pendingPreviewVisible = await secondary.page
        .locator(".invitation-preview")
        .isVisible()
        .catch(() => false);
      summary.pendingUnavailableMessage = await secondary.page
        .getByText(
          "This invitation is unavailable, expired, revoked or already used. Ask a team owner for a new one.",
          { exact: true },
        )
        .isVisible()
        .catch(() => false);
      summary.pendingSessionFailure = await secondary.page
        .getByRole("heading", { name: /^(Sign in again|Check your session)$/ })
        .isVisible()
        .catch(() => false);
      summary.pendingExpiredMessage = await secondary.page
        .getByText(
          "The displayed invitation has expired. Ask a current owner for a new link.",
          { exact: true },
        )
        .isVisible()
        .catch(() => false);
      await owner.mutation(api.invitations.revoke, {
        teamId: team._id,
        invitationId: created.invitationId,
      });
      summary.testInvitationRevoked = true;
    }
  }
}

try {
  checks(
    new URL(process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI).origin === origin,
  );
  backend = new URL(process.env.NEXT_PUBLIC_CONVEX_URL).hostname;
  for (const account of passwordOnly ? [2] : onboardingOnly ? [1] : [1, 2])
    for (const field of ["EMAIL", "PASSWORD"])
      checks(Boolean(process.env[`WORKOS_WORKER_ACCOUNT${account}_${field}`]));
  browser = await chromium.launch({
    channel: "chrome",
    headless: onboardingOnly || passwordOnly || invitationsOnly,
    timeout: 20_000,
  });
  stage = "primary normal sign-in and returning memberships";
  const primary = await signIn(passwordOnly ? 2 : 1);
  summary.primarySignIn = true;
  if (invitationsOnly) {
    stage = "read authorized invitation test memberships";
    await invitations(primary);
    summary.completed = true;
  } else if (passwordOnly) {
    stage = "resolve real password widget for test account 2";
    await account(primary);
    await until(() => primary.settings);
    const original = process.env.WORKOS_WORKER_ACCOUNT2_PASSWORD;
    checks(
      primary.settings.passwordAuthEnabled &&
        original.length >= primary.settings.passwordPolicy.minimumLength,
    );
    const temporary = `Aa1!${randomBytes(32).toString("base64url")}`;
    stage = "change password through the official widget";
    await changePassword(primary, original, temporary);
    summary.passwordChangeConfirmed = true;
    stage = "verify changed password through normal sign-in";
    const changed = await signIn(2, temporary);
    await account(changed);
    checks(changed.me.id === primary.me.id);
    summary.changedPasswordSignIn = true;
    stage = "restore the configured password through the widget";
    await changePassword(changed, temporary, original);
    summary.configuredPasswordRestored = true;
    stage = "verify restored configured password through normal sign-in";
    const restored = await signIn(2, original);
    await account(restored);
    checks(restored.me.id === primary.me.id);
    summary.restoredPasswordSignIn = true;
    checks(!summary.blockedApplicationWrite && !summary.blockedProviderWrite);
    summary.completed = true;
  } else if (onboardingOnly) {
    stage = "read real account authentication capabilities";
    await account(primary);
    await until(() => primary.settings);
    summary.mfaAllowed = primary.settings.mfaEnabled === true;
    summary.mfaCurrentlyEnrolled = primary.me.mfaEnabled === true;
    summary.passwordAllowed = primary.settings.passwordAuthEnabled === true;
    const current = primary.sessions.find(
      (item) => item.id === primary.sessionId,
    );
    const expiresAt = Date.parse(current?.state?.expiresAt);
    summary.naturalSessionExpiryAvailable = Number.isFinite(expiresAt);
    if (Number.isFinite(expiresAt))
      summary.naturalSessionExpiryWithin45Minutes =
        expiresAt - Date.now() <= 45 * 60_000;
    const beforeResponse = await primary.context.request.get(
      `${origin}/api/workspace`,
      { timeout: 20_000, maxRetries: 0 },
    );
    checks(beforeResponse.ok());
    const before = (await beforeResponse.json()).teams;
    await beforeResponse.dispose();
    stage = "real invalid invitation inspection through the normal join form";
    await primary.page.goto(`${origin}/join#${invalidInvitation}`, {
      waitUntil: "domcontentloaded",
    });
    const code = primary.page.getByLabel("Private invitation link or code", {
      exact: true,
    });
    await until(() => code.isEnabled());
    summary.invitationFragmentRetained =
      (await code.inputValue()) === invalidInvitation;
    summary.invitationFragmentRemovedFromAddress =
      new URL(primary.page.url()).hash === "";
    await code.fill(invalidInvitation);
    await primary.page
      .getByRole("button", { name: "Review invitation", exact: true })
      .click();
    await primary.page
      .getByText(
        "This invitation is unavailable, expired, revoked or already used. Ask a team owner for a new one.",
        { exact: true },
      )
      .waitFor();
    checks(summary.invalidInvitationInspections === 1);
    summary.invalidInvitationDenied = true;
    const afterResponse = await primary.context.request.get(
      `${origin}/api/workspace`,
      { timeout: 20_000, maxRetries: 0 },
    );
    checks(afterResponse.ok());
    const after = (await afterResponse.json()).teams;
    await afterResponse.dispose();
    checks(
      before.length === after.length &&
        before.every((item) =>
          after.some(
            (other) =>
              other.team?._id === item.team?._id && other.role === item.role,
          ),
        ),
    );
    summary.invitationMembershipsUnchanged = true;
    checks(!summary.blockedApplicationWrite && !summary.blockedProviderWrite);
    summary.completed = true;
  } else {
    stage = "secondary normal sign-in and returning memberships";
    const secondary = await signIn(2);
    summary.secondarySignIn = true;
    stage = "real account widgets and distinct identities";
    await account(primary);
    await account(secondary);
    checks(primary.me.id !== secondary.me.id);
    summary.distinctIdentities = true;
    summary.realWidgetsResolved = true;
    console.log("REAL_SESSIONS_IDENTITIES_AND_WIDGETS_VERIFIED");
    summary.passwordControlAvailable = await primary.page
      .getByRole("region", { name: "Security", exact: true })
      .getByRole("button", { name: "Change", exact: true })
      .isVisible();
    summary.mfaSetupAvailable = await primary.page
      .getByRole("button", { name: "Set up authenticator app", exact: true })
      .isVisible();
    summary.accountDeletionAbsent =
      (await primary.page
        .getByRole("button", { name: /delete account/i })
        .count()) === 0;

    if (process.env.REPRORELAY_LIVE_ACCOUNT_SKIP_PROFILE !== "true") {
      stage = "profile edit persisted after reload";
      const originalName = {
        firstName: primary.me.firstName ?? "",
        lastName: primary.me.lastName ?? "",
      };
      await editName(primary, `Acceptance${Date.now()}`, originalName.lastName);
      summary.profileEditPersisted = true;
      stage = "restore original profile and verify persistence";
      await editName(primary, originalName.firstName, originalName.lastName);
      summary.profileRestored = true;
      console.log("PROFILE_CHANGE_AND_RESTORATION_VERIFIED");
    }

    stage = "create isolated remote session using normal sign-in";
    const remote = await signIn(1);
    checks(remote.sessionId !== primary.sessionId);
    summary.distinctRemoteSession = true;
    await account(primary);
    const otherSessions = primary.sessions.filter(
      (item) => item.id !== primary.sessionId,
    );
    const remoteIndex = otherSessions.findIndex(
      (item) => item.id === remote.sessionId,
    );
    checks(remoteIndex >= 0);
    stage = "revoke only the newly created remote session through the widget";
    await primary.page
      .getByRole("region", { name: "Sessions", exact: true })
      .getByRole("button", { name: "Sign out", exact: true })
      .nth(remoteIndex)
      .click();
    const confirmation = primary.page.getByRole("alertdialog", {
      name: "Sign out of device?",
      exact: true,
    });
    await confirmation
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    checks(primary.revocations === 0);
    summary.remoteRevokeCancel = true;
    await primary.page
      .getByRole("region", { name: "Sessions", exact: true })
      .getByRole("button", { name: "Sign out", exact: true })
      .nth(remoteIndex)
      .click();
    allowedRevocation = remote.sessionId;
    await confirmation
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await until(() => primary.revocations === 1 || primary.providerErrors);
    checks(primary.revocations === 1);
    await confirmation.waitFor({ state: "hidden" });
    await account(primary);
    checks(!primary.sessions.some((item) => item.id === remote.sessionId));
    summary.remoteSessionRemovedFromProvider = true;
    summary.remoteSessionImmediatelyDenied =
      (await session(remote.context)).status === 401;
    await remote.page.bringToFront();
    stage =
      "observe remote revocation private-surface removal without clock changes";
    const remoteRemoved = await remote.page
      .getByRole("heading", { name: "Sign in again", exact: true })
      .waitFor({ timeout: 75_000 })
      .then(
        () => true,
        () => false,
      );
    summary.remotePrivateSurfaceRemoved = remoteRemoved;
    summary.remoteSessionDeniedAfterObservation =
      (await session(remote.context)).status === 401;
    console.log("REMOTE_REVOCATION_OBSERVATION_COMPLETE");

    stage = "cross-tab sign-out and independent account isolation";
    const sibling = await pageFor(primary.context);
    await sibling.page.goto(`${origin}/app`, { waitUntil: "domcontentloaded" });
    await sibling.page
      .getByRole("button", { name: "Create team", exact: true })
      .waitFor();
    await primary.page.bringToFront();
    await primary.page
      .locator('form[action="/sign-out"]')
      .getByRole("button")
      .click();
    await primary.page.waitForURL(
      (url) =>
        url.origin === origin &&
        url.pathname === "/sign-in" &&
        url.searchParams.get("signedOut") === "1",
      { timeout: 30_000 },
    );
    await sibling.page.waitForURL(
      (url) => url.origin === origin && url.pathname === "/",
      { timeout: 15_000 },
    );
    checks((await session(primary.context)).status === 401);
    checks(
      (await sibling.page
        .locator(".personal-settings, .team-row, .team-details")
        .count()) === 0,
    );
    checks((await session(secondary.context)).status === 200);
    summary.signOutReturn = true;
    summary.crossTabPrivateSurfaceRemoved = true;
    summary.independentAccountUnaffected = true;
    stage = "signed-out protected account and workspace navigation";
    for (const path of ["/account", "/app"]) {
      await primary.page.goto(`${origin}${path}`, {
        waitUntil: "domcontentloaded",
      });
      await primary.page.waitForURL(
        (url) => url.origin === origin && url.pathname === "/sign-in",
        { timeout: 15_000 },
      );
      checks(new URL(primary.page.url()).pathname === "/sign-in");
    }
    summary.protectedNavigationDenied = true;
    checks(
      summary.remotePrivateSurfaceRemoved &&
        summary.remoteSessionDeniedAfterObservation &&
        !summary.blockedApplicationWrite &&
        !summary.blockedProviderWrite,
    );
    summary.completed = true;
  }
} catch {
  summary.completed = false;
  summary.failedStage = stage;
} finally {
  summary.providerRestrictionDetected = halted;
  await browser?.close().catch(() => {
    summary.browserCloseFailed = true;
  });
  console.log(JSON.stringify(summary));
  if (!summary.completed) process.exitCode = 1;
}
