import { expect, test, type Page } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const date = "2026-12-01T12:00:00.000Z";
const initialUser = {
  id: "user_synthetic", email: "developer@example.test", emailVerified: true,
  firstName: "Synthetic", lastName: "Developer", profilePictureUrl: null,
  mfaEnabled: false, mfaLastUsedAt: null, passwordSet: true, passwordLastUsedAt: date,
  createdAt: date, updatedAt: date, connectedAccounts: [],
};
const session = (id: string, isCurrent: boolean) => ({
  id, isCurrent, ipAddress: null, userAgent: null, organizationId: null,
  createdAt: date, updatedAt: date, lastActivityAt: date,
  state: { tag: "active", expiresAt: "2099-01-01T00:00:00.000Z" }, currentLocation: null,
});

async function mockWidgets(page: Page, options: { deny?: boolean; rejectEdit?: boolean; rejectAvatar?: boolean; holdVerification?: Promise<void>; holdSessionSend?: Promise<void>; holdSessionConfirm?: Promise<void>; holdSessionCancel?: Promise<void>; rejectSessionSignOut?: boolean; sessionLifetime?: number; mfaEnabled?: boolean } = {}) {
  let user = { ...initialUser };
  let sessions = [session("synthetic_session_001", true), session("synthetic_session_other", false)];
  const writes: { operation: string; input: Record<string, unknown> }[] = [];
  const unexpected: string[] = [];
  let sessionValid = true;
  let avatarChoice = { seed: "Synthetic Developer", source: "full" };
  let sessionTarget = "";
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(base).origin) {
      if (url.pathname === "/account/session") return route.fulfill({ status: sessionValid ? 200 : 401, json: sessionValid ? { sessionId: "synthetic_session_001" } : {} });
      if (url.pathname === "/account/sessions") {
        if (options.deny) return route.fulfill({ status: 503, json: { error: "Unavailable" } });
        if (request.method() === "GET") return route.fulfill({ json: { sessionId: "synthetic_session_001", sessions } });
        expect(request.headers()["x-account-session"]).toBe("synthetic_session_001");
        const fields = Object.fromEntries(new URLSearchParams(request.postData() ?? ""));
        if (fields.action === "send") {
          sessionTarget = fields.target;
          writes.push({ operation: "SendVerificationCode", input: {} });
          await options.holdSessionSend;
          return route.fulfill({ json: { state: "verification", sessionId: "synthetic_session_001", requestId: "synthetic_request", expiresAt: Date.now() + (options.sessionLifetime ?? 300_000) } });
        }
        if (fields.action === "confirm") {
          writes.push({ operation: "VerifyCurrentEmail", input: { authenticationChallengeId: "synthetic_challenge", code: fields.code } });
          await options.holdSessionConfirm;
          if (fields.code !== "123456") return route.fulfill({ status: 400, json: { error: "Incorrect code", retryable: true } });
          writes.push(sessionTarget === "others" ? { operation: "RevokeAllSessions", input: { currentSessionId: "synthetic_session_001" } } : { operation: "RevokeSession", input: { sessionId: sessionTarget } });
          if (options.rejectSessionSignOut) return route.abort("failed");
          sessions = sessions.filter(item => item.isCurrent || (sessionTarget !== "others" && item.id !== sessionTarget));
          return route.fulfill({ json: { state: "complete", sessionId: "synthetic_session_001" } });
        }
        if (fields.action === "cancel") {
          await options.holdSessionCancel;
          return route.fulfill({ json: { state: "cancelled", sessionId: "synthetic_session_001" } });
        }
        unexpected.push(`Account sessions ${fields.action}`);
        return route.abort();
      }
      if (url.pathname === "/account/avatar") {
        if (request.method() === "POST") {
          const fields = Object.fromEntries(new URLSearchParams(request.postData() ?? ""));
          writes.push({ operation: "SaveAvatar", input: fields });
          if (options.rejectAvatar) return route.abort("failed");
          expect(request.headers()["x-account-session"]).toBe("synthetic_session_001");
          avatarChoice = { seed: fields.seed, source: fields.source };
          return route.fulfill({ json: { choice: avatarChoice, sessionId: "synthetic_session_001" } });
        }
        return route.fulfill({ json: { choice: avatarChoice, sessionId: "synthetic_session_001", names: { name: "", firstName: user.firstName, lastName: user.lastName } } });
      }
      return route.continue();
    }
    if (url.hostname !== "api.workos.com" || url.pathname !== "/client/graphql") {
      unexpected.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    }
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": new URL(base).origin, "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" } });
    const body = request.postDataJSON();
    const operation = body.operationName ?? /(?:query|mutation)\s+(\w+)/.exec(body.query)?.[1];
    const input = body.variables?.input ?? {};
    if (/^mutation\b/.test(body.query.trim())) writes.push({ operation, input });
    if (options.deny) return route.fulfill({ json: { errors: [{ message: "synthetic-private-provider-detail", extensions: { code: "FORBIDDEN" } }] } });
    let data: unknown;
    if (operation === "Me") data = { me: user };
    else if (operation === "AuthenticationSettings") data = { authenticationSettings: { mfaEnabled: options.mfaEnabled ?? true, mfaRequired: false, passkeyAuthEnabled: false, passwordAuthEnabled: true, passwordPolicy: { minimumLength: 12, minimumStrength: 0, rejectsBreachedPasswords: true, requiresLowercase: false, requiresUppercase: false, requiresNumber: false, requiresSymbol: false } } };
    else if (operation === "Sessions") data = { sessions };
    else if (operation === "UpdateProfile") {
      if (options.rejectEdit) return route.fulfill({ json: { errors: [{ message: "synthetic-private-provider-detail" }] } });
      user = { ...user, ...input };
      data = { updateProfile: { __typename: "ProfileUpdated", user } };
    } else if (operation === "SendVerificationCode") {
      await options.holdVerification;
      data = { sendVerificationCode: { __typename: "VerificationCodeSent", authenticationChallengeId: "synthetic_challenge", expiresAt: "2099-01-01T00:00:00.000Z" } };
    } else if (operation === "VerifyCurrentEmail") {
      data = { verifyCurrentEmail: { __typename: "CurrentEmailVerified", elevatedAccessToken: "synthetic_elevated_token", expiresAt: "2099-01-01T00:00:00.000Z" } };
    } else if (operation === "SendEmailChange") {
      data = { sendEmailChange: { __typename: "EmailChangeSent", expiresAt: "2099-01-01T00:00:00.000Z" } };
    } else if (operation === "RevokeSession") {
      const revoked = sessions.find(item => item.id === input.sessionId);
      sessions = sessions.filter(item => item.id !== input.sessionId);
      data = { revokeSession: { __typename: "SessionRevoked", session: revoked } };
    } else {
      unexpected.push(operation ?? "unknown operation");
      return route.abort();
    }
    return route.fulfill({ json: { data } });
  });
  return { writes, unexpected, expire: () => { sessionValid = false; } };
}

test("real profile widget edits synthetic names only after save", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const profile = page.getByRole("region", { name: "Profile", exact: true });
  await expect(profile.getByText("Synthetic Developer", { exact: true })).toBeVisible();
  await profile.getByLabel("Full name", { exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit name" });
  await dialog.getByLabel("First name").fill("Updated");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(mock.writes).toEqual([]);
  await profile.getByLabel("Full name", { exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("First name").fill("Updated");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(profile.getByText("Updated Developer", { exact: true })).toBeVisible();
  expect(mock.writes).toEqual([{ operation: "UpdateProfile", input: { firstName: "Updated", lastName: "Developer" } }]);
  expect(mock.unexpected).toEqual([]);
  await page.screenshot({ path: "artifacts/phase1-review/widgets-desktop.png", fullPage: true });
});

test("a rejected profile edit preserves the form and sanitizes provider details", async ({ page }) => {
  const mock = await mockWidgets(page, { rejectEdit: true });
  await page.goto(`${base}?scenario=account-widgets`);
  await page.getByRole("region", { name: "Profile", exact: true }).getByLabel("Full name", { exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit name" });
  await dialog.getByLabel("First name").fill("Pending");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByText("Your account request could not be confirmed. Reload to check your account before trying again.", { exact: true }).first()).toBeVisible();
  await expect(dialog.getByLabel("First name")).toHaveValue("Pending");
  await expect(page.locator("body")).not.toContainText("synthetic-private-provider-detail");
  expect(mock.writes).toHaveLength(1);
});

test("remote session removal requires a fresh email code and preserves this device", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const sessions = page.getByRole("region", { name: "Sessions", exact: true });
  await expect(sessions.getByText("This device", { exact: true })).toBeVisible();
  const remove = sessions.getByRole("button", { name: "Sign out", exact: true }).first();
  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Sign out of device?" });
  await expect(dialog).toContainText("We'll email you a code to confirm.");
  await expect(dialog).not.toContainText("WorkOS");
  await dialog.getByRole("button", { name: "Keep unchanged" }).click();
  expect(mock.writes).toEqual([]);
  await remove.click();
  await dialog.getByRole("button", { name: "Send verification code", exact: true }).click();
  const verification = page.getByRole("dialog", { name: "Verify your email", exact: true });
  await expect(verification).toBeVisible();
  await expect(verification).toContainText("Enter the code sent to your email.");
  await expect(verification).not.toContainText("WorkOS");
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
  await expect(verification.getByRole("button", { name: "Verify", exact: true })).toBeDisabled();
  await verification.getByLabel("Email verification code").fill("123456");
  await verification.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sessions.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
  await expect(sessions.getByText("This device", { exact: true })).toBeVisible();
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail", "RevokeSession"]);
  expect(mock.writes.at(-1)).toEqual({ operation: "RevokeSession", input: { sessionId: "synthetic_session_other" } });
  expect(mock.unexpected).toEqual([]);
});

async function sessionVerification(page: Page, bulk = false) {
  const sessions = page.getByRole("region", { name: "Sessions", exact: true });
  const buttons = sessions.getByRole("button", { name: "Sign out", exact: true });
  await (bulk ? buttons.last() : buttons.first()).click();
  await page.getByRole("dialog").getByRole("button", { name: "Send verification code" }).click();
  const dialog = page.getByRole("dialog", { name: "Verify your email", exact: true });
  await expect(dialog.getByLabel("Email verification code")).toBeVisible();
  return dialog;
}

test("session verification supports segmented OTP entry, editing, paste and autofill", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  const input = dialog.getByLabel("Email verification code");
  const slots = dialog.locator("[data-otp-slot]");
  await expect(slots).toHaveCount(6);
  await expect(dialog.getByRole("textbox")).toHaveCount(1);
  await expect(input).toHaveAttribute("autocomplete", "one-time-code");
  await expect(input).toHaveAttribute("inputmode", "numeric");
  await input.pressSequentially("123");
  await expect(slots).toHaveText(["1", "2", "3", "", "", ""]);
  await expect(dialog.getByRole("button", { name: "Verify", exact: true })).toBeDisabled();
  await input.press("Backspace");
  await expect(input).toHaveValue("12");
  await input.pressSequentially("3456");
  await expect(input).toHaveValue("123456");
  await input.press("ArrowLeft");
  await input.press("Backspace");
  await expect(input).toHaveValue("12346");
  await input.fill("");
  await input.evaluate(element => {
    const data = new DataTransfer(); data.setData("text/plain", "123 456");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(input).toHaveValue("123456");
  await expect(slots).toHaveText(["1", "2", "3", "4", "5", "6"]);
  await input.fill("654321");
  await expect(slots).toHaveText(["6", "5", "4", "3", "2", "1"]);
  const thirdSlot = (await slots.nth(2).boundingBox())!;
  await page.mouse.click(thirdSlot.x + thirdSlot.width / 2, thirdSlot.y + thirdSlot.height / 2);
  await input.press("9");
  await expect(input).toHaveValue("659321");
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
  await input.fill("123456");
  await expect(dialog.locator('[data-otp-slot][data-active="true"]')).toHaveCount(1);
  await input.press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail", "RevokeSession"]);
});

test("an incorrect session code cannot revoke anything and can be corrected explicitly", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  await dialog.getByLabel("Email verification code").fill("000000");
  await dialog.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("That code is incorrect. Check the email and try again.");
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail"]);
  await expect(dialog.getByLabel("Email verification code")).toHaveValue("");
  await expect(dialog.getByLabel("Email verification code")).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByLabel("Email verification code")).toBeFocused();
  await dialog.getByLabel("Email verification code").fill("123456");
  await dialog.getByLabel("Email verification code").press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail", "VerifyCurrentEmail", "RevokeSession"]);
});

test("all-other-session sign-out verifies email before preserving the current session", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page, true);
  await expect(dialog).toContainText("Enter the code sent to your email.");
  await expect(dialog).not.toContainText(/Sign out of|WorkOS/);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
  await dialog.getByLabel("Email verification code").fill("123456");
  await dialog.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Sessions", exact: true }).getByText("This device", { exact: true })).toBeVisible();
  expect(mock.writes.at(-1)).toEqual({ operation: "RevokeAllSessions", input: { currentSessionId: "synthetic_session_001" } });
  expect(mock.unexpected).toEqual([]);
});

test("cancelling session email verification clears the code without signing out devices", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  await dialog.getByLabel("Email verification code").fill("123");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
  await expect(page.getByRole("region", { name: "Sessions", exact: true }).getByRole("button", { name: "Sign out", exact: true }).first()).toBeFocused();
  await page.getByRole("region", { name: "Sessions", exact: true }).getByRole("button", { name: "Sign out", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Send verification code", exact: true })).toBeVisible();
  await expect(page.getByLabel("Email verification code")).toHaveCount(0);
});

test("session code sending locks the action and does not duplicate pending requests", async ({ page }) => {
  let release!: () => void;
  const holdSessionSend = new Promise<void>(resolve => { release = resolve; });
  const mock = await mockWidgets(page, { holdSessionSend });
  await page.goto(`${base}?scenario=account-widgets`);
  await page.getByRole("region", { name: "Sessions", exact: true }).getByRole("button", { name: "Sign out", exact: true }).first().click();
  try {
    await page.getByRole("dialog").getByRole("button", { name: "Send verification code" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Sending code…" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
  } finally { release(); }
  await expect(page.getByLabel("Email verification code")).toBeVisible();
});

test("pending code verification locks the dialog and submits only once", async ({ page }) => {
  let release!: () => void;
  const holdSessionConfirm = new Promise<void>(resolve => { release = resolve; });
  const mock = await mockWidgets(page, { holdSessionConfirm });
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  const input = dialog.getByLabel("Email verification code");
  await input.fill("123456");
  try {
    await input.press("Enter");
    await expect(dialog).toHaveAttribute("aria-busy", "true");
    await expect(input).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Verifying…", exact: true })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail"]);
  } finally { release(); }
  await expect(dialog).toHaveCount(0);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail", "RevokeSession"]);
});

test("pending cancellation locks code verification until the challenge is cleared", async ({ page }) => {
  let release!: () => void;
  const holdSessionCancel = new Promise<void>(resolve => { release = resolve; });
  const mock = await mockWidgets(page, { holdSessionCancel });
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  await dialog.getByLabel("Email verification code").fill("123456");
  try {
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveAttribute("aria-busy", "true");
    await expect(dialog.getByLabel("Email verification code")).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Verify", exact: true })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Cancelling…", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
  } finally { release(); }
  await expect(dialog).toHaveCount(0);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
});

test("an uncertain sign-out hides controls and waits for reload without replay", async ({ page }) => {
  const mock = await mockWidgets(page, { rejectSessionSignOut: true });
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  await dialog.getByLabel("Email verification code").fill("123456");
  await dialog.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const sessions = page.getByRole("region", { name: "Sessions", exact: true });
  await expect(sessions.getByRole("alert")).toContainText("session request could not be confirmed");
  await expect(sessions.getByRole("button", { name: "Reload sessions" })).toBeVisible();
  await expect(sessions.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail", "RevokeSession"]);
});

test("expiring a session challenge discards its code before another sign-out", async ({ page }) => {
  await page.clock.install();
  const mock = await mockWidgets(page, { sessionLifetime: 30_000 });
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  await dialog.getByLabel("Email verification code").fill("123");
  await page.clock.fastForward(30_000);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Sessions", exact: true }).getByRole("alert")).toContainText("verification code expired");
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
});

test("session loss discards an open email challenge and never submits its code", async ({ page }) => {
  await page.clock.install();
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  await dialog.getByLabel("Email verification code").fill("123");
  mock.expire();
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("alert")).toContainText("Your session ended");
  await expect(dialog).toHaveCount(0);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
});

for (const theme of ["light", "dark"] as const) for (const width of [320, 1280]) test(`session verification is keyboard accessible and fits ${width}px in ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: theme });
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const dialog = await sessionVerification(page);
  const input = dialog.getByLabel("Email verification code");
  await expect(input).toBeFocused();
  await expect(dialog.locator("[data-otp-slot]")).toHaveCount(6);
  await expect(dialog.getByRole("button", { name: "Verify", exact: true })).toBeDisabled();
  await input.press("Tab");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  await dialog.screenshot({ path: `artifacts/phase1-review/session-verification-${theme}-${width}-empty.png` });
  await input.fill("123456");
  await input.press("Tab");
  await expect(dialog.getByRole("button", { name: "Verify", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Verify", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(input).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const bounds = (await dialog.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  const clipped = await dialog.locator("[data-otp-slot]").evaluateAll(slots => slots.some(slot => { const rect = slot.getBoundingClientRect(); return rect.width < 28 || rect.left < 0 || rect.right > window.innerWidth; }));
  expect(clipped).toBe(false);
  const slots = await dialog.locator("[data-otp-slot]").evaluateAll(elements => elements.map(element => { const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height }; }));
  for (const slot of slots) expect(Math.abs(slot.width - slot.height)).toBeLessThan(1);
  expect(Math.abs((slots[0].x + slots[5].x + slots[5].width) / 2 - (bounds.x + bounds.width / 2))).toBeLessThan(1);
  const form = (await dialog.locator("form").boundingBox())!;
  const verify = (await dialog.getByRole("button", { name: "Verify", exact: true }).boundingBox())!;
  expect(verify.width).toBeCloseTo(form.width, 0);
  expect(verify.y).toBeGreaterThan(slots[0].y + slots[0].height);
  await dialog.screenshot({ path: `artifacts/phase1-review/session-verification-${theme}-${width}.png` });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
});

test("security exposes password and MFA controls without passkeys or deletion", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const security = page.getByRole("region", { name: "Security", exact: true });
  await expect(security.getByText("Password", { exact: true })).toBeVisible();
  await expect(security.getByRole("button", { name: "Set up authenticator app" })).toBeVisible();
  await security.getByRole("button", { name: "Change", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Enter your current password", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Enter your new password", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(security).not.toContainText(/passkey|delete account/i);
  expect(mock.writes).toEqual([]);
  expect(mock.unexpected).toEqual([]);
});

for (const theme of ["light", "dark"] as const) for (const width of [320, 1280]) test(`email verification actions look enabled and preserve pending and empty states at ${width}px in ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: theme });
  let release!: () => void;
  const holdVerification = new Promise<void>(resolve => { release = resolve; });
  const mock = await mockWidgets(page, { holdVerification });
  await page.goto(`${base}?scenario=account-widgets`);
  await page.getByRole("region", { name: "Profile", exact: true }).getByLabel("Email address", { exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  const send = page.getByRole("button", { name: "Send verification code", exact: true });
  const expectEnabledAppearance = async () => {
    await expect(send).toBeEnabled();
    const channels = await send.evaluate(element => getComputedStyle(element).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number));
    expect(channels.every(value => theme === "light" ? value < 60 : value > 225)).toBe(true);
  };
  await expectEnabledAppearance();
  await send.focus();
  await expect(send).toBeFocused();
  await page.screenshot({ path: `artifacts/phase1-review/verification-enabled-${theme}-${width}.png`, fullPage: true });
  try {
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog").locator('button[type="submit"]')).toBeDisabled();
    expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode"]);
  } finally { release(); }
  const dialog = page.getByRole("dialog");
  for (let index = 0; index < 6; index++) await dialog.locator(`input[name="otp-${index}"]`).fill(String(index + 1));
  await expect(page.getByRole("dialog", { name: "Change email address", exact: true })).toBeVisible();
  await expect(send).toBeDisabled();
  await dialog.getByLabel("New email address", { exact: true }).fill("changed@example.test");
  await expectEnabledAppearance();
  await send.click();
  await expect(dialog.getByText("changed@example.test", { exact: true })).toBeVisible();
  expect(mock.writes.map(write => write.operation)).toEqual(["SendVerificationCode", "VerifyCurrentEmail", "SendEmailChange"]);
  expect(mock.unexpected).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test("disabled provider MFA and passkeys expose only password management", async ({ page }) => {
  const mock = await mockWidgets(page, { mfaEnabled: false });
  await page.goto(`${base}?scenario=account-widgets`);
  const security = page.getByRole("region", { name: "Security", exact: true });
  await expect(security.getByRole("button", { name: "Change", exact: true })).toBeVisible();
  await expect(security).not.toContainText(/authenticator|passkey/i);
  expect(mock.writes).toEqual([]);
});

test("provider denial displays sanitized errors in the actual widgets", async ({ page }) => {
  const mock = await mockWidgets(page, { deny: true });
  await page.goto(`${base}?scenario=account-widgets`);
  await expect(page.getByRole("heading", { name: "Incorrect permissions" })).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Sessions", exact: true }).getByRole("alert")).toContainText("session request could not be confirmed");
  await expect(page.locator("body")).not.toContainText("synthetic-private-provider-detail");
  expect(mock.writes).toEqual([]);
  expect(mock.unexpected).toEqual([]);
});

test("session loss unmounts actual widgets and an open profile dialog", async ({ page }) => {
  await page.clock.install();
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  await page.getByRole("region", { name: "Profile", exact: true }).getByLabel("Full name", { exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  mock.expire();
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("alert")).toContainText("Your session ended");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(initialUser.email)).toHaveCount(0);
  expect(mock.writes).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`real widgets fit a compact ${theme} account page`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: theme });
  await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  await expect(page.getByRole("region", { name: "Profile", exact: true }).getByText(initialUser.email)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.getByRole("region", { name: "Sessions", exact: true }).getByText("This device", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const clipped = await page.locator(".personal-widget").evaluateAll(panels => panels.flatMap(panel => {
    const bounds = panel.getBoundingClientRect();
    return [...panel.querySelectorAll("button, [role=definition]")].filter(control => {
      const rect = control.getBoundingClientRect();
      return rect.width > 0 && (rect.left < bounds.left || rect.right > bounds.right);
    }).map(control => control.textContent);
  }));
  expect(clipped).toEqual([]);
  const picture = (await page.getByRole("img", { name: "Your doodle profile picture preview" }).boundingBox())!;
  const rotate = page.getByRole("button", { name: "Rotate profile picture" });
  const control = (await rotate.boundingBox())!;
  expect(control.width).toBeGreaterThanOrEqual(44);
  expect(control.height).toBeGreaterThanOrEqual(44);
  expect(control.x).toBeGreaterThan(picture.x + picture.width / 2);
  expect(control.y).toBeGreaterThan(picture.y + picture.height / 2);
  expect(Math.abs(control.x + control.width - picture.x - picture.width)).toBeLessThanOrEqual(4);
  expect(Math.abs(control.y + control.height - picture.y - picture.height)).toBeLessThanOrEqual(4);
  await expect(rotate.locator("svg")).toHaveCount(1);
  await expect(rotate).toHaveText("");
  await expect(page.getByRole("button", { name: "Next doodle" })).toHaveCount(0);
  expect((await page.getByRole("region", { name: "Profile", exact: true }).getByText(initialUser.email).boundingBox())!.width).toBeGreaterThan(150);
  await page.screenshot({ path: `artifacts/phase1-review/widgets-compact-${theme}.png`, fullPage: true });
});

test("doodle pictures cycle through names, words and random faces, and save only by explicit choice", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const preview = page.getByRole("img", { name: "Your doodle profile picture preview" });
  const picture = await preview.getAttribute("src");
  expect(picture).toMatch(/^data:image\/svg\+xml/);
  await expect(page.getByText("Based on your full name", { exact: true })).toBeVisible();
  const next = page.getByRole("button", { name: "Rotate profile picture" });
  await expect(next).toBeEnabled();
  const sidebar = page.getByRole("link", { name: "Account settings for Synthetic Developer" }).locator("img");
  const originalSidebar = await sidebar.getAttribute("src");
  for (const label of ["Based on your first name", "Based on your last name", "Based on a word", "Based on a word", "Based on a word", "A random doodle"]) {
    await next.click();
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
  const selected = await preview.getAttribute("src");
  expect(selected).not.toBe(picture);
  expect(mock.writes).toEqual([]);
  await expect(sidebar).toHaveAttribute("src", originalSidebar!);
  await page.getByRole("button", { name: "Save picture" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Picture saved." })).toBeVisible();
  expect(mock.writes).toHaveLength(1);
  expect(mock.writes[0].operation).toBe("SaveAvatar");
  const savedSidebar = await sidebar.getAttribute("src");
  expect(savedSidebar).not.toBe(originalSidebar);
  await page.reload();
  await expect(preview).toHaveAttribute("src", selected!);
  await expect(sidebar).toHaveAttribute("src", savedSidebar!);
  expect(mock.writes).toHaveLength(1);
  expect(mock.unexpected).toEqual([]);
});

test("a picture reset is a keyboard-operable preview until saved", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const preview = page.getByRole("img", { name: "Your doodle profile picture preview" });
  const first = await preview.getAttribute("src");
  const next = page.getByRole("button", { name: "Rotate profile picture" });
  await expect(next).toBeEnabled();
  await next.focus(); await page.keyboard.press("Enter");
  await expect(next).toBeFocused();
  await expect(preview).not.toHaveAttribute("src", first!);
  await page.getByRole("button", { name: "Use full name" }).click();
  await expect(preview).toHaveAttribute("src", first!);
  await expect(page.getByRole("button", { name: "Save picture" })).toBeDisabled();
  expect(mock.writes).toEqual([]);
});

test("an unconfirmed picture save preserves the preview and requires reload without replay", async ({ page }) => {
  const mock = await mockWidgets(page, { rejectAvatar: true });
  await page.goto(`${base}?scenario=account-widgets`);
  await page.getByRole("button", { name: "Rotate profile picture" }).click();
  const preview = await page.getByRole("img", { name: "Your doodle profile picture preview" }).getAttribute("src");
  await page.getByRole("button", { name: "Save picture" }).click();
  await expect(page.getByRole("alert")).toContainText("picture change could not be confirmed");
  await expect(page.getByRole("button", { name: "Reload picture" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save picture" })).toBeDisabled();
  await expect(page.getByRole("img", { name: "Your doodle profile picture preview" })).toHaveAttribute("src", preview!);
  expect(mock.writes).toHaveLength(1);
});
