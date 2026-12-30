import { expect, test, type Page } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

async function openReports(page: Page, scenario: string) {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true }).click();
}

test("empty workspaces explain invitation joining without implying that a team ID grants access", async ({ page }) => {
  await page.goto(`${base}?scenario=empty`);
  await expect(page.getByRole("heading", { name: "No teams yet" })).toBeVisible();
  await expect(page.getByText("Create a team to become its owner, or ask a team owner for a private join code or invitation link.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Join a team", exact: true })).toHaveAttribute("href", "/join");
  await expect(page.getByText("Team IDs alone do not grant access.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Create requests", { exact: true })).toHaveText("0");
});

test("connection errors offer recovery without claiming a local-only backend or a known configuration failure", async ({ page }) => {
  for (const scenario of ["offline", "error"]) {
    await page.goto(`${base}?scenario=${scenario}`);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Reload workspace");
    await expect(alert).toContainText("team owner");
    await expect(alert).not.toContainText("local setup");
    await expect(alert).not.toContainText("WorkOS configuration");
    await expect(page.getByRole("heading", { name: "Team context" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create team", exact: true })).toHaveCount(0);
  }
});

for (const scenario of ["reports-no-targets", "reports-admin"]) {
  test(`${scenario}: target setup is a keyboard-accessible navigation action, not a write or execution`, async ({ page }) => {
    const external: string[] = [];
    page.on("request", request => { if (!request.url().startsWith(base)) external.push(request.url()); });
    await openReports(page, scenario);
    if (scenario === "reports-admin") await page.getByRole("button", { name: "Disable report target", exact: true }).click();
    await expect(page.getByRole("button", { name: "New report", exact: true })).toBeDisabled();
    const shortcut = page.getByRole("button", { name: "Open approved targets", exact: true });
    await expect(shortcut).toBeVisible();
    await shortcut.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Approved targets", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Register target", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Target name", exact: true })).toBeFocused();
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    for (const counter of ["Settings requests", "Report saves", "Plan requests"]) await expect(page.getByLabel(counter, { exact: true })).toHaveText("0");
    expect(external).toEqual([]);
  });
}

test("developers and viewers do not receive a target-management shortcut", async ({ page }) => {
  for (const role of ["developer", "viewer"]) {
    await openReports(page, `reports-${role}`);
    await page.getByRole("button", { name: "Disable report target", exact: true }).click();
    await expect(page.getByRole("button", { name: "Open approved targets", exact: true })).toHaveCount(0);
    await expect(page.getByText("Ask an admin or owner to register or enable an authorized application in Approved targets.", { exact: false })).toBeVisible();
    if (role === "viewer") await expect(page.getByRole("button", { name: "New report", exact: true })).toHaveCount(0);
    else await expect(page.getByRole("button", { name: "New report", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Settings requests", { exact: true })).toHaveText("0");
  }
});

test("target navigation stays locked during pending and uncertain report saves", async ({ page }) => {
  for (const scenario of ["reports-create-pending", "reports-create-failed"]) {
    await openReports(page, scenario);
    await page.getByRole("button", { name: "New report", exact: true }).click();
    await page.getByRole("combobox", { name: "Approved target", exact: true }).click();
    await page.getByRole("option").filter({ hasText: "Synthetic checkout" }).click();
    await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Synthetic readiness report");
    await page.getByRole("textbox", { name: "Bug description", exact: true }).fill("Expected one discount, observed two.");
    await page.getByRole("button", { name: "Save report", exact: true }).click();
    if (scenario === "reports-create-pending") await expect(page.getByRole("button", { name: "Saving report…", exact: true })).toBeDisabled();
    else await expect(page.getByRole("alert")).toContainText("The change was not confirmed");
    await page.getByRole("button", { name: "Disable report target", exact: true }).click();
    const shortcut = page.getByRole("button", { name: "Open approved targets", exact: true });
    await expect(shortcut).toBeDisabled();
    await shortcut.dispatchEvent("click");
    await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
    await expect(page.getByLabel("Report saves", { exact: true })).toHaveText("1");
    await expect(page.getByLabel("Settings requests", { exact: true })).toHaveText("0");
  }
});

test("target guidance fits both themes at desktop and narrow mobile sizes", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await openReports(page, "reports-no-targets");
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const shortcut = page.getByRole("button", { name: "Open approved targets", exact: true });
      await expect(shortcut).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`targets-${width}-${theme}.png`) });
      await shortcut.click();
      await expect(page.getByRole("heading", { name: "Approved targets", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});
