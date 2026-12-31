import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const syntheticToken = "a".repeat(64);
async function open(page: Page, scenario = "invitation-join") { const url = `${base}?scenario=${scenario}#${syntheticToken}`; if (page.url() === url) await page.goto(base); await page.goto(url); }
async function review(page: Page) { await page.getByRole("button", { name: "Review invitation", exact: true }).click(); await expect(page.getByRole("heading", { name: "Invitation engineering", exact: true })).toBeFocused(); }
async function confirmJoin(page: Page) { await page.getByRole("checkbox", { name: "I reviewed this exact team and role and want this account to join.", exact: true }).check(); await page.getByRole("button", { name: "Join this team", exact: true }).click(); }

test("opening an invitation strips its fragment without inspecting or changing membership until explicit review and acceptance", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await open(page);
  await expect(page.getByLabel("Private invitation link or code", { exact: true })).toHaveValue(syntheticToken);
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await review(page);
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toBeDisabled();
  await confirmJoin(page);
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You joined the team", exact: true })).toBeVisible();
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
  expect(requests.every(url => !url.includes(syntheticToken))).toBe(true);
  expect(await page.evaluate(token => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }).includes(token), syntheticToken)).toBe(false);
});
test("signed-out handoff does not redirect a secret to sign-in or fetch invitation details", async ({ page }) => {
  await open(page, "invitation-signed-out");
  await expect(page.getByRole("heading", { name: "Sign in before joining", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/sign-in?from=join");
  await expect(page.getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/sign-up?from=join");
  await expect(page.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("link", { name: "Open workspace" })).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByText("then reopen the original invitation link", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
});
test("invalid, cross-origin and query-string links are rejected locally without inspecting", async ({ page }) => {
  await open(page); const field = page.getByLabel("Private invitation link or code", { exact: true });
  for (const value of ["bad", `https://other.invalid/join#${syntheticToken}`, `${base}join?token=${syntheticToken}`]) {
    await field.fill(value); await page.getByRole("button", { name: "Review invitation", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("valid invitation code");
  }
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
});
test("revoked and unavailable invitations hide old review and never grant access", async ({ page }) => {
  await open(page, "invitation-invalid"); await page.getByRole("button", { name: "Review invitation", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable, expired, revoked or already used");
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toHaveCount(0);
  await open(page); await review(page); await confirmJoin(page);
  await page.getByRole("button", { name: "Revoke fixture invitation", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable, expired, revoked or already used");
  await expect(page.getByRole("heading", { name: "Invitation engineering", exact: true })).toHaveCount(0);
});
test("pending and uncertain acceptance prevent duplicates or automatic replay", async ({ page }) => {
  await open(page, "invitation-pending"); await review(page); await confirmJoin(page);
  await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("button", { name: "Joining team…", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("a").filter({ hasText: /^Back to workspace$/ })).not.toHaveAttribute("href");
  await page.getByRole("button", { name: "Resolve invitation request", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(page.getByRole("heading", { name: "You joined the team", exact: true })).toBeVisible();
  await open(page, "invitation-uncertain"); await review(page); await confirmJoin(page); await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("change was not confirmed");
  await expect(page.getByText("Synthetic raw provider detail", { exact: false })).toHaveCount(0);
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toHaveCount(0);
});
test("connection/session loss clears review, secrets and late pending results", async ({ page }) => {
  for (const label of ["Lose invitation session", "Lose invitation connection"]) {
    await open(page, "invitation-pending"); await review(page); await confirmJoin(page); await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
    await page.getByRole("button", { name: label, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await page.getByRole("button", { name: "Resolve invitation request", exact: true }).click();
    await expect(page.getByRole("heading", { name: "You joined the team", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Restore invitation connection", exact: true }).click();
    await expect(page.getByLabel("Private invitation link or code", { exact: true })).toHaveValue("");
  }
});
test("owner creation defaults to viewer, requires role attestation, supports private copy fallback and deliberate revocation", async ({ page }) => {
  await open(page, "invitation-owner");
  await expect(page.getByRole("combobox", { name: "Invited role", exact: true })).toHaveText("Viewer");
  await expect(page.getByRole("button", { name: "Create join code", exact: true })).toBeDisabled();
  await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check();
  await page.getByRole("button", { name: "Create join code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toBeVisible();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } }));
  await page.getByRole("button", { name: "Copy invitation link", exact: true }).click();
  await expect(page.getByLabel("Invitation link for manual copy", { exact: true })).toHaveValue(/\/join#[a-f0-9]{64}$/);
  await page.getByRole("button", { name: "Revoke invitation synthetic_invitation_1", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Existing members keep their access");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
  await page.getByRole("button", { name: "Revoke invitation synthetic_invitation_1", exact: true }).click();
  await page.getByRole("button", { name: "Revoke invitation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Team invitations", exact: true })).toContainText("revoked");
  await expect(page.getByLabel("Membership control writes", { exact: true })).toHaveText("0");
});
test("invitation writes share access-settings locks and obsolete owner/query contexts discard links", async ({ page }) => {
  await open(page, "invitation-owner-pending"); await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check(); await page.getByRole("button", { name: "Create join code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add member", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Invitation navigation locked", { exact: true })).toHaveText("true");
  await page.getByRole("button", { name: "Demote invitation owner", exact: true }).click();
  await page.getByRole("button", { name: "Resolve invitation request", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
  for (const label of ["Fail invitation query", "Load invitation query"]) {
    await open(page, "invitation-owner"); await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check(); await page.getByRole("button", { name: "Create join code", exact: true }).click();
    await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toBeVisible();
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
  }
});

test("role edits reset owner review, expired previews clear the secret and uncertain creation hides old link material", async ({ page }) => {
  await open(page, "invitation-owner");
  await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check();
  await page.getByRole("combobox", { name: "Invited role", exact: true }).click();
  await page.getByRole("option", { name: "Admin", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /I authorize one recipient/ })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Create join code", exact: true })).toBeDisabled();
  await open(page, "invitation-expiring"); await review(page);
  await expect(page.getByRole("alert").filter({ hasText: "displayed invitation has expired" })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("heading", { name: "Invitation engineering", exact: true })).toHaveCount(0);
  await open(page, "invitation-owner-uncertain");
  await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check();
  await page.getByRole("button", { name: "Create join code", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("change was not confirmed");
  await expect(page.getByRole("button", { name: "Create join code", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
});
test("both-theme invitation forms preserve keyboard confirmation and fit desktop and narrow screens", async ({ page }) => {
  test.setTimeout(60000); await mkdir(".impeccable/review/invitations", { recursive: true });
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 }); await open(page); await review(page); await confirmJoin(page);
      await page.keyboard.press("Shift+Tab"); await expect(page.getByRole("button", { name: "Confirm joining team", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator(".invitation-page").screenshot({ path: `.impeccable/review/invitations/${theme}-${width}-join.png` });
      await open(page, "invitation-owner");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator("main").screenshot({ path: `.impeccable/review/invitations/${theme}-${width}-owner.png` });
    }
  }
  expect(errors).toEqual([]);
});

test("the real public invitation landing renders without redirecting anonymous users or accepting anything", async ({ request }) => {
  const response = await request.get("http://127.0.0.1:3101/join", { maxRedirects: 0 });
  expect(response.status()).toBe(200); expect(await response.text()).toContain("Join a team");
});
