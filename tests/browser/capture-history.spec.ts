import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = "http://127.0.0.1:" + (process.env.REPRORELAY_UI_FIXTURE_PORT || "3103");
const inspect = (page: Page) => page.getByRole("button", { name: "Inspect session synthetic_session_capture" });
async function open(page: Page, scenario = "session-private") {
  await page.goto(`${base}/?scenario=${scenario}`);
  await inspect(page).click();
  await expect(page.getByRole("heading", { name: "Session details", exact: true })).toBeFocused();
}
async function load(page: Page, scenario = "session-private") {
  await open(page, scenario);
  await page.getByRole("button", { name: "Load private steps", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved step review", exact: true })).toBeFocused();
}

test("report-level history lists metadata without loading steps or rendering a video player", async ({ page }) => {
  await page.goto(`${base}/?scenario=session-private`);
  await expect(page.getByRole("heading", { name: "Synthetic navigation panel stays closed" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Session history", exact: true })).toBeVisible();
  await expect(page.getByLabel("Session reads", { exact: true })).toHaveText("0");
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
  await expect(page.locator("video, audio")).toHaveCount(0);
  await inspect(page).click();
  await expect(page.getByLabel("Session reads", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Load private steps", exact: true }).click();
  await expect(page.getByRole("list", { name: "Reviewed plan actions" }).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toBeVisible();
  await expect(page.getByLabel("Session reads", { exact: true })).toHaveText("1");
  await page.getByRole("button", { name: "Close steps", exact: true }).click();
  await expect(page.getByRole("button", { name: "Load private steps", exact: true })).toBeFocused();
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
});

test("independent sharing requires explicit review and confirmation without requesting a run", async ({ page }) => {
  await load(page);
  const share = page.getByRole("button", { name: "Review session sharing", exact: true });
  await expect(share).toBeDisabled();
  await page.getByRole("checkbox", { name: /I inspected every saved step/ }).check();
  await share.click();
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(share).toBeFocused();
  await expect(page.getByLabel("Session shares", { exact: true })).toHaveText("0");
  await share.click();
  await page.getByRole("button", { name: "Confirm session sharing", exact: true }).click();
  await expect(page.getByLabel("Session shares", { exact: true })).toHaveText("1");
  await expect(page.getByLabel("Session requests", { exact: true })).toHaveText("0");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Load private steps", exact: true })).toBeVisible();
});

test("the uploader can inspect private steps without a self-sharing shortcut", async ({ page }) => {
  await load(page, "session-uploader");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review session sharing", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review run request", exact: true })).toHaveCount(0);
});

test("a viewer can review shared steps without write actions", async ({ page }) => {
  await load(page, "session-viewer");
  await expect(page.getByRole("button", { name: "Delete session attachment", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review run request", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review session sharing", exact: true })).toHaveCount(0);
});

test("a shared plan becomes an explicit awaiting-approval request with linked navigation", async ({ page }) => {
  await load(page, "session-shared");
  await page.getByRole("button", { name: "Review run request", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("copied run plan remains");
  await expect(page.getByRole("dialog")).toContainText("Execution has not started");
  await expect(page.getByLabel("Session requests", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Request independent approval", exact: true }).click();
  await expect(page.getByLabel("Session requests", { exact: true })).toHaveText("1");
  await expect(page.getByRole("list", { name: "Session run requests" })).toContainText("Awaiting approval");
  await page.getByRole("button", { name: "Open run", exact: true }).click();
  await expect(page.getByLabel("Opened run", { exact: true })).toHaveText("synthetic_session_run");
});

test("deletion needs consequence confirmation and removes loaded steps", async ({ page }) => {
  await load(page);
  await page.getByRole("button", { name: "Delete session attachment", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("existing run snapshots");
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Session deletions", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Delete session attachment", exact: true }).click();
  await page.getByRole("button", { name: "Confirm session deletion", exact: true }).click();
  await expect(page.getByLabel("Session deletions", { exact: true })).toHaveText("1");
  await expect(page.getByText(/This attachment was deleted/)).toBeVisible();
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
});

for (const [scenario, message] of [["session-empty", "No sessions available to you"], ["session-loading", "Checking session history and current access"], ["session-error", "Session history or your access could not be confirmed"], ["session-wrong-team", "Session history or your access could not be confirmed"]] as const) {
  test(`${scenario} hides prior content and provides a truthful state`, async ({ page }) => {
    await page.goto(`${base}/?scenario=${scenario}`);
    await expect(page.getByText(message, { exact: false }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Load private steps", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Session reads", { exact: true })).toHaveText("0");
  });
}

for (const scenario of ["session-expired", "session-deleted"]) test(`${scenario} never loads steps`, async ({ page }) => {
  await open(page, scenario);
  await expect(page.getByRole("button", { name: "Load private steps", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Session reads", { exact: true })).toHaveText("0");
});

for (const operation of ["connection loss", "role loss", "missing or unshared", "expiry", "external deletion"]) test(`loaded content is cleared after ${operation}`, async ({ page }) => {
  await load(page);
  await page.getByRole("checkbox", { name: /I inspected every saved step/ }).check();
  await page.getByRole("button", { name: "Review session sharing", exact: true }).click();
  // This synthetic control models an external reactive update while the dialog is open.
  await page.evaluate(label => { const button = [...document.querySelectorAll("button")].find(node => node.textContent === label); button?.click(); }, `Simulate ${operation}`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Session shares", { exact: true })).toHaveText("0");
});

for (const scenario of ["session-denied", "session-wrong-content", "session-wrong-origin"]) test(`${scenario} suppresses unsafe content and locks actions`, async ({ page }) => {
  await open(page, scenario);
  await page.getByRole("button", { name: "Load private steps", exact: true }).click();
  await expect(page.getByLabel("Navigation locked", { exact: true })).toHaveText("true");
  await expect(page.getByLabel("Session reads", { exact: true })).toHaveText("1");
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
});

test("ambiguous sharing hides loaded content, keeps navigation locked and never replays the request", async ({ page }) => {
  await load(page, "session-uncertain");
  await page.getByRole("checkbox", { name: /I inspected every saved step/ }).check();
  await page.getByRole("button", { name: "Review session sharing", exact: true }).click();
  await page.getByRole("button", { name: "Confirm session sharing", exact: true }).click();
  await expect(page.getByLabel("Session shares", { exact: true })).toHaveText("1");
  await expect(page.getByLabel("Navigation locked", { exact: true })).toHaveText("true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
  await expect(page.getByText("Synthetic private provider payload", { exact: false })).toHaveCount(0);
});

test("pending sharing prevents duplicate submission and navigation", async ({ page }) => {
  await load(page, "session-pending");
  await page.getByRole("checkbox", { name: /I inspected every saved step/ }).check();
  await page.getByRole("button", { name: "Review session sharing", exact: true }).click();
  await page.getByRole("button", { name: "Confirm session sharing", exact: true }).click();
  await expect(page.getByLabel("Navigation locked", { exact: true })).toHaveText("true");
  await expect(page.getByRole("button", { name: "Sharing reviewed steps...", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => { [...document.querySelectorAll("button")].find(node => node.textContent === "Resolve pending request")?.click(); });
  await expect(page.getByLabel("Session shares", { exact: true })).toHaveText("1");
  await expect(page.getByLabel("Navigation locked", { exact: true })).toHaveText("false");
});

test("a late read cannot restore content after connection loss", async ({ page }) => {
  await open(page, "session-read-pending");
  await page.getByRole("button", { name: "Load private steps", exact: true }).click();
  await page.getByRole("button", { name: "Simulate connection loss", exact: true }).click();
  await page.getByRole("button", { name: "Resolve pending request", exact: true }).click();
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Saved step review", exact: true })).toHaveCount(0);
});

test("a locally elapsed access deadline clears loaded steps without a metadata update", async ({ page }) => {
  await page.clock.install();
  await load(page);
  await page.clock.fastForward(7 * 86400000);
  await expect(page.getByText(/has reached its access deadline/)).toBeVisible();
  await expect(page.getByText('[data-testid="menu-toggle"]', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Session reads", { exact: true })).toHaveText("1");
  await expect(page.getByLabel("Session shares", { exact: true })).toHaveText("0");
});

for (const theme of ["light", "dark"]) for (const width of [1440, 1024, 390, 320]) test(`session review layout ${theme} ${width}px`, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.name));
  await page.setViewportSize({ width, height: 1000 });
  await page.addInitScript(theme => localStorage.setItem("reprorelay-theme", theme), theme);
  await load(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await mkdir("artifacts/session-history", { recursive: true });
  await page.screenshot({ path: `artifacts/session-history/review-${theme}-${width}.png`, fullPage: true });
  await page.getByRole("checkbox", { name: /I inspected every saved step/ }).check();
  await page.getByRole("button", { name: "Review session sharing", exact: true }).click();
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  expect(await page.getByRole("dialog").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: `artifacts/session-history/share-${theme}-${width}.png` });
  expect(errors).toEqual([]);
});
