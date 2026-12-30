import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const checkboxName = "I understand that this removes my own access to this team.";
async function open(page: Page, scenario = "leave-developer") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Departure engineering workspace" }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Access settings", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Access settings", exact: true })).toBeVisible();
}
async function review(page: Page) {
  await page.getByRole("button", { name: "Leave team", exact: true }).click();
  return page.getByRole("dialog", { name: "Leave this team?", exact: true });
}
async function confirm(page: Page) {
  const dialog = await review(page);
  await dialog.getByRole("checkbox", { name: checkboxName }).check();
  await dialog.getByRole("button", { name: "Confirm leaving team", exact: true }).click();
}
async function control(page: Page, name: string) {
  // Only test-state changes bypass dialog inertness, never the application controls under test.
  await page.getByRole("button", { name, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
}

for (const role of ["viewer", "developer", "admin", "coowner"]) {
  test(`${role} departure sends only an exact reviewed self-removal and reacts to membership removal`, async ({ page }) => {
    const external: string[] = [];
    page.on("request", request => { if (!request.url().startsWith(base)) external.push(request.url()); });
    await open(page, `leave-${role}`);
    if (role !== "coowner") await expect(page.getByRole("button", { name: "Add member", exact: true })).toHaveCount(0);
    await confirm(page);
    await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Team members" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Access settings", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open Remaining workspace workspace" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open Departure engineering workspace" })).toHaveCount(0);
    await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("1");
    expect(JSON.parse(await page.getByLabel("Last departure request", { exact: true }).textContent() ?? "{}")).toEqual({ function: "teams:leave", args: { teamId: "synthetic_departure_team", expectedTeamName: "Departure engineering", leaveReviewed: true } });
    expect(external).toEqual([]);
  });
}

test("last owner is blocked locally and a stale co-owner snapshot is denied by the backend", async ({ page }) => {
  await open(page, "leave-last-owner");
  await expect(page.getByRole("button", { name: "Leave team", exact: true })).toBeDisabled();
  await expect(page.getByText("You are the last owner.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("0");
  await open(page, "leave-stale-owner");
  await confirm(page);
  await expect(page.getByRole("alert")).toContainText("Keep at least one owner");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Team members" })).toBeVisible();
  await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("1");
});

test("confirmation is cancel-first, keyboard checkbox is reachable in both directions, and review resets", async ({ page }) => {
  await open(page);
  let dialog = await review(page);
  const cancel = dialog.getByRole("button", { name: "Keep unchanged" });
  const checkbox = dialog.getByRole("checkbox", { name: checkboxName });
  const submit = dialog.getByRole("button", { name: "Confirm leaving team", exact: true });
  await expect(cancel).toBeFocused();
  await expect(submit).toBeDisabled();
  await expect(checkbox).not.toBeChecked();
  await page.keyboard.press("Tab");
  await expect(checkbox).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(checkbox).toBeFocused();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
  await page.keyboard.press("Shift+Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(checkbox).toBeFocused();
  await cancel.click();
  await expect(page.getByRole("button", { name: "Leave team", exact: true })).toBeFocused();
  dialog = await review(page);
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Leave team", exact: true })).toBeFocused();
  await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("0");
});

test("pending departure prevents duplicate writes, Escape cancellation and workspace navigation", async ({ page }) => {
  await open(page, "leave-pending");
  const dialog = await review(page);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Confirm leaving team", exact: true }).dblclick();
  await expect(dialog.getByRole("button", { name: "Leaving team…" })).toBeDisabled();
  await expect(dialog.getByRole("checkbox")).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeDisabled();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByRole("button", { name: "All workspaces" })).toBeDisabled();
  await expect(page.locator(".desktop-navigation").getByRole("link", { name: "Reports", exact: true })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("1");
  await control(page, "Resolve departure");
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
  await expect(page.locator("#desktop-team")).toBeEnabled();
});

for (const scenario of ["uncertain", "missing", "denied", "unauthenticated", "team-changed"]) {
  test(`${scenario} departure result never replays or invents success`, async ({ page }) => {
    await open(page, `leave-${scenario}`);
    await confirm(page);
    await expect(page.getByRole("alert")).toContainText(scenario === "team-changed" ? "team changed after review" : ["denied", "unauthenticated"].includes(scenario) ? "Team settings are hidden" : "The change was not confirmed");
    await expect(page.getByRole("heading", { name: "You left this team" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Reload workspace", exact: true })).toBeVisible();
    await expect(page.locator("#desktop-team")).toBeDisabled();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    if (["denied", "unauthenticated"].includes(scenario)) await expect(page.getByRole("list", { name: "Team members" })).toHaveCount(0);
    else await expect(page.getByRole("button", { name: "Leave team", exact: true })).toBeDisabled();
    await expect(page.locator("body")).not.toContainText("Synthetic raw provider detail");
    await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("1");
  });
}

test("confirmed departure hides settings even before the membership subscription catches up", async ({ page }) => {
  await open(page, "leave-delayed-reactivity");
  await confirm(page);
  await expect(page.getByRole("heading", { name: "You left this team" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Team members" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Leave team", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Return to workspaces" })).toHaveAttribute("href", "/app");
  await control(page, "Remove departure membership");
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
});

for (const change of ["Change departure role", "Rename departure team", "Remove remaining owner", "Load departure roster", "Deny departure roster", "Remove departure membership", "Lose departure session", "Lose departure connection"]) {
  test(`review is discarded on context change: ${change}`, async ({ page }) => {
    await open(page, "leave-coowner");
    const dialog = await review(page);
    await dialog.getByRole("checkbox").check();
    await control(page, change);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("0");
    if (change === "Remove remaining owner") await expect(page.getByRole("button", { name: "Leave team", exact: true })).toBeDisabled();
    if (["Change departure role", "Rename departure team"].includes(change)) {
      const next = await review(page);
      await expect(next.getByRole("checkbox")).not.toBeChecked();
      if (change === "Rename departure team") await expect(next).toContainText("Renamed departure team");
    }
    if (["Lose departure session", "Lose departure connection", "Deny departure roster", "Remove departure membership"].includes(change)) await expect(page.getByRole("list", { name: "Team members" })).toHaveCount(0);
  });
}

for (const change of ["Change departure role", "Remove departure membership", "Deny departure roster", "Lose departure session", "Lose departure connection"]) {
  test(`late departure response cannot restore obsolete context: ${change}`, async ({ page }) => {
    await open(page, "leave-pending");
    await confirm(page);
    await control(page, change);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await control(page, "Resolve departure");
    await expect(page.getByLabel("Settled departure requests", { exact: true })).toHaveText("1");
    await expect(page.getByRole("heading", { name: "You left this team" })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Departure requests", { exact: true })).toHaveText("1");
  });
}

test("loading roster offers no departure control", async ({ page }) => {
  await open(page, "leave-loading");
  await expect(page.getByRole("status").filter({ hasText: "Loading team access" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave team", exact: true })).toHaveCount(0);
});

test("departure confirmation preserves the workspace design and fits both themes at four widths", async ({ page }) => {
  test.setTimeout(90000);
  await mkdir(".impeccable/review/team-leave", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "leave-viewer");
      const dialog = await review(page);
      await page.evaluate(() => document.fonts.ready);
      await expect(dialog).toContainText("Departure engineering");
      await expect(dialog).toContainText("synthetic_departure_team");
      await expect(dialog).toContainText("does not delete team data");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.screenshot({ path: `.impeccable/review/team-leave/confirm-${theme}-${width}.png` });
      await page.keyboard.press("Shift+Tab");
      await expect(dialog.getByRole("checkbox")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Leave team", exact: true })).toBeFocused();
    }
  }
  expect(errors).toEqual([]);
});
