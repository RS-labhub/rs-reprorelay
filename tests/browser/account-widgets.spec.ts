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

async function mockWidgets(page: Page, options: { deny?: boolean; rejectEdit?: boolean; rejectAvatar?: boolean; holdVerification?: Promise<void>; mfaEnabled?: boolean } = {}) {
  let user = { ...initialUser };
  let sessions = [session("synthetic_session_001", true), session("synthetic_session_other", false)];
  const writes: { operation: string; input: Record<string, unknown> }[] = [];
  const unexpected: string[] = [];
  let sessionValid = true;
  let avatarChoice = { seed: "Synthetic Developer", source: "full" };
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(base).origin) {
      if (url.pathname === "/account/session") return route.fulfill({ status: sessionValid ? 200 : 401, json: sessionValid ? { sessionId: "synthetic_session_001" } : {} });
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

test("remote session removal requires confirmation and refreshes the actual sessions widget", async ({ page }) => {
  const mock = await mockWidgets(page);
  await page.goto(`${base}?scenario=account-widgets`);
  const sessions = page.getByRole("region", { name: "Sessions", exact: true });
  await expect(sessions.getByText("This device", { exact: true })).toBeVisible();
  const remove = sessions.getByRole("button", { name: "Sign out", exact: true }).first();
  await remove.click();
  const dialog = page.getByRole("alertdialog", { name: "Sign out of device?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(mock.writes).toEqual([]);
  await remove.click();
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sessions.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
  expect(mock.writes).toEqual([{ operation: "RevokeSession", input: { sessionId: "synthetic_session_other" } }]);
  expect(mock.unexpected).toEqual([]);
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
  await expect(page.getByRole("heading", { name: "Incorrect permissions" })).toHaveCount(3);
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
