import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
test("custom limits require fresh review, and deletion invalidates the unused preview", async ({ page }) => {
  await page.goto(`${base}?scenario=invitation-owner`);
  const people = page.getByLabel("Max people"), expiry = page.getByLabel("Expiry (hours)");
  await expect(people).toHaveValue("1");
  await expect(expiry).toHaveValue("24");
  const review = page.getByRole("checkbox");
  await review.press("Space");
  await expect(review).toBeChecked();
  await expect(review).toHaveCSS("appearance", "none");
  await people.fill("4");
  await expect(review).not.toBeChecked();
  await expiry.fill("0");
  await expect(review).toBeDisabled();
  await expiry.fill("48");
  await expect(review).toHaveAccessibleName(/up to 4 people.*48 hours/);
  await review.check();
  await page.getByRole("button", { name: "Create join code" }).click();
  await expect(page.locator(".invitation-copy")).toContainText("Up to 4 people");
  await expect(page.locator(".invitation-history")).toContainText("Created by Alex Example");
  await expect(page.locator(".invitation-history")).toContainText("0 of 4 joined");
  await page.getByRole("button", { name: /Delete unused invitation/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Invitation mutations")).toHaveText("1");
  await page.getByRole("button", { name: /Delete unused invitation/ }).click();
  await page.getByRole("button", { name: "Delete invitation", exact: true }).click();
  await expect(page.locator(".invitation-copy, .invitation-history")).toHaveCount(0);
  await expect(page.getByLabel("Invitation mutations")).toHaveText("2");
});

test("invitation failures offer recovery without setup instructions or writes", async ({ page }) => {
  await page.goto(`${base}?scenario=invitation-owner`);
  await page.getByRole("button", { name: "Fail invitation query" }).click();
  await expect(page.getByRole("alert")).toContainText("reopen Access settings");
  await expect(page.getByRole("alert")).not.toContainText(/backend|Convex|install/i);
  await page.getByRole("button", { name: "Members", exact: true }).click();
  await expect(page.getByRole("list", { name: "Team members" })).toBeVisible();
  await expect(page.getByLabel("Invitation mutations")).toHaveText("0");
});

test("member contact values copy separately and email disappears on owner loss", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async (value: string) => { document.title = value; } } }));
  await page.goto(`${base}?scenario=invitation-owner`);
  await page.getByRole("button", { name: "Members", exact: true }).click();
  const roster = page.getByRole("list", { name: "Team members" });
  await expect(roster).toContainText("Alex Example");
  await roster.getByRole("button", { name: /Copy email/ }).click();
  await expect(page).toHaveTitle("alex@example.test");
  await expect(roster.getByRole("button", { name: /Copy email/ })).toHaveAttribute("data-copied", "true");
  await expect(roster).not.toContainText("user_owner");
  await expect(roster.getByRole("button", { name: /Copy user ID/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Add member" }).click();
  await page.getByText("Check existing member IDs").click();
  const copyId = page.getByRole("button", { name: "Copy user ID: user_owner" });
  await copyId.click();
  await expect(roster.getByRole("button", { name: /Copy email/ })).toHaveAttribute("data-copied", "false");
  await expect(copyId).toHaveAttribute("data-copied", "true");
  await expect(page).toHaveTitle("user_owner");
  await page.getByRole("button", { name: "Demote invitation owner" }).click();
  await expect(copyId).toHaveCount(0);
  await expect(roster).not.toContainText("alex@example.test");
  await expect(page.getByRole("button", { name: "Invites", exact: true })).toHaveCount(0);
});
async function createCode(page: Page) {
  await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check();
  await page.getByRole("button", { name: "Create join code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy join code", exact: true })).toBeVisible();
}

test("team destinations are grouped with one active page and no added dashboard guidance", async ({ page }) => {
  await page.goto(`${base}?scenario=settings`);
  const nav = page.locator(".desktop-navigation");
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Workspaces");
  await expect(page.getByText("Open a workspace to see its reports, runs and team settings.", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  const group = nav.getByRole("group", { name: "Selected team", exact: true });
  await expect(group.getByRole("link", { name: "Reports", exact: true })).toBeVisible();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Overview");
  await expect(page.getByRole("heading", { name: "What would you like to do?", exact: true })).toHaveCount(0);
  await expect(page.getByText("Local-first workspace", { exact: true })).toHaveCount(0);
  await group.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Reports");
  await expect(page.locator(".section-team")).toContainText("Platform reliability");
  await expect(page.locator(".section-team").getByRole("button", { name: "Copy team ID" })).toBeVisible();
  await expect(nav.locator('[aria-current="page"]')).toHaveText("Reports");
  await group.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Team context", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Invite people", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Access settings", exact: true })).toBeVisible();
  await expect(page.getByLabel("Settings requests", { exact: true })).toHaveText("0");
  await nav.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Simulate role demotion", exact: true }).click();
  await expect(page.getByRole("button", { name: "Invite people", exact: true })).toHaveCount(0);
});

test("copying a join code and its link uses one existing invitation and the code can be reviewed before joining", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => { (window as unknown as { syntheticCopy: string }).syntheticCopy = value; } } }));
  await page.goto(`${base}?scenario=invitation-owner`);
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await createCode(page);
  await expect(page.getByRole("button", { name: "Create join code" })).toHaveCount(0);
  await expect(page.locator(".invitation-copy")).toContainText("Single use");
  await expect(page.getByRole("heading", { name: /Join code ready for/ })).toBeFocused();
  await expect(page.locator(".invitation-secret code")).toHaveText(/^[• ]+$/);
  await page.getByRole("button", { name: "Show code" }).click();
  expect(await page.locator(".invitation-secret code").evaluate(node => /^[a-f0-9]{64}$/.test(node.textContent ?? ""))).toBe(true);
  await page.getByRole("button", { name: "Mask code" }).click();
  await expect(page.locator(".invitation-secret code")).toHaveText(/^[• ]+$/);
  await page.getByRole("button", { name: "Copy join code", exact: true }).click();
  const code = await page.evaluate(() => (window as unknown as { syntheticCopy: string }).syntheticCopy);
  expect(code).toMatch(/^[a-f0-9]{64}$/);
  await expect(page.getByRole("status").filter({ hasText: "Join code copied." })).toBeVisible();
  await page.getByRole("button", { name: "Copy invitation link", exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { syntheticCopy: string }).syntheticCopy)).toBe(`${base}join#${code}`);
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
  expect(await page.evaluate(value => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }).includes(value), code)).toBe(false);
  await page.getByRole("button", { name: "Hide invitation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy join code", exact: true })).toHaveCount(0);
  await page.goto(`${base}?scenario=invitation-join`);
  await page.getByLabel("Private invitation link or code", { exact: true }).fill(code);
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Review invitation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Invitation engineering", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
});

test("manual code copy is selectable and clears on revocation, owner loss and invitation query loss", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("synthetic clipboard refusal"); } } }));
  for (const loss of ["Demote invitation owner", "Fail invitation query", "Load invitation query", "revoke"]) {
    await page.goto(`${base}?scenario=invitation-owner`);
    await createCode(page);
    await page.getByRole("button", { name: "Copy join code", exact: true }).click();
    const input = page.getByLabel("Join code for manual copy", { exact: true });
    await expect(input).toHaveValue(/^[a-f0-9]{64}$/);
    await input.focus();
    expect(await input.evaluate((element: HTMLInputElement) => element.selectionEnd! - element.selectionStart!)).toBe(64);
    if (loss === "revoke") {
      await page.getByRole("button", { name: "Revoke invitation synthetic_invitation_1", exact: true }).click();
      await page.getByRole("button", { name: "Revoke invitation", exact: true }).click();
      await expect(page.locator(".invitation-history")).toContainText("revoked");
      await expect(page.locator(".invitation-history")).toContainText("0 of 1 joined");
      await page.getByRole("button", { name: /Delete unused invitation/ }).click();
      await page.getByRole("button", { name: "Delete invitation", exact: true }).click();
      await expect(page.locator(".invitation-history")).toHaveCount(0);
      await expect(page.getByLabel("Invitation mutations")).toHaveText("3");
    } else await page.getByRole("button", { name: loss, exact: true }).click();
    await expect(input).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Copy join code", exact: true })).toHaveCount(0);
  }
});

test("an expired owner invitation clears the code without another write", async ({ page }) => {
  await page.clock.install();
  await page.goto(`${base}?scenario=invitation-owner`);
  await createCode(page);
  await page.clock.fastForward(86401000);
  await expect(page.getByRole("button", { name: "Copy join code", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
});

test("grouped navigation and invitation-code controls fit both themes and desktop/mobile widths", async ({ page }) => {
  test.setTimeout(90000);
  await mkdir(".impeccable/review/workspace-invitations", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const external: string[] = [];
  page.on("request", request => { if (!request.url().startsWith(base)) external.push(request.url()); });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${base}?scenario=settings`);
      await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
      if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
      const nav = page.locator(width < 768 ? ".navigation-drawer" : ".desktop-navigation");
      const links = nav.getByRole("group", { name: "Selected team", exact: true }).getByRole("link");
      for (let index = 1; index < await links.count(); index++) {
        const previous = (await links.nth(index - 1).boundingBox())!;
        const current = (await links.nth(index).boundingBox())!;
        expect(current.y - previous.y - previous.height).toBeGreaterThanOrEqual(6);
      }
      await page.screenshot({ path: `.impeccable/review/workspace-invitations/${theme}-${width}-navigation.png` });
      await nav.getByRole("link", { name: "Overview", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Team context", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Invite people", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Access settings", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.goto(`${base}?scenario=invitation-owner`);
      await createCode(page);
      await page.screenshot({ path: `.impeccable/review/workspace-invitations/${theme}-${width}-invitation.png`, fullPage: true });
      const invitations = page.getByRole("region", { name: "Team invitations", exact: true });
      const roster = page.getByRole("list", { name: "Team members", exact: true });
      await expect(invitations).toBeVisible();
      await expect(roster).toHaveCount(0);
      await page.getByRole("button", { name: "Members", exact: true }).click();
      await expect(roster).toBeVisible();
      await expect(invitations).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
