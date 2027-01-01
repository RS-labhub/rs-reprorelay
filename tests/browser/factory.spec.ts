import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const team = "synthetic_factory_team";
const open = (page: Page, scenario = "factory-ready", tab = "factory") => page.goto(`${base}?scenario=${scenario}&team=${team}&tab=${tab}`);
const factoryLink = (page: Page) => page.locator('.desktop-navigation').getByRole("link", { name: "Factory", exact: true });

test("Factory is discoverable in the selected-team sidebar and restores its URL without record context", async ({ page }) => {
  await open(page, "factory-ready", "overview");
  await factoryLink(page).click();
  await expect(page.getByRole("heading", { name: "Factory", exact: true })).toBeFocused();
  await expect(factoryLink(page)).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/tab=factory/);
  await page.getByRole("button", { name: "Inspect factory transport" }).click();
  await expect(page).toHaveURL(/tab=factory/);
  await page.goto(`${base}?scenario=factory-ready&team=${team}&tab=factory&run=irrelevant&report=irrelevant`);
  await expect(page.getByRole("heading", { name: "From report to verified result" })).toBeVisible();
  await expect(page).not.toHaveURL(/run=|report=/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Factory", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "All workspaces", exact: true }).click();
  await expect(factoryLink(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "From report to verified result" })).toHaveCount(0);
});

for (const role of ["owner", "admin", "developer", "viewer"]) {
  test(`${role} receives an appropriate next action without approval or execution controls`, async ({ page }) => {
    await open(page, `factory-empty-${role}`);
    const intro = page.getByRole("region", { name: "From report to verified result" });
    await expect(intro.getByRole("button", { name: role === "viewer" ? "View run results" : "New report", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Approve and queue|Confirm approval|Start run|Execute run/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open worker pairing" })).toHaveCount(role === "viewer" ? 0 : 1);
    await expect(page.getByText(/No pending runs in these queue windows/)).toBeVisible();
    await intro.getByRole("button").click();
    await expect(page).toHaveURL(role === "viewer" ? /tab=runs/ : /tab=reports/);
    if (role !== "viewer") await expect(page.getByText("New report form selected")).toBeVisible();
  });
}

for (const role of ["owner", "developer"]) {
  test(`missing approved targets guide the ${role} to the appropriate handoff`, async ({ page }) => {
    await open(page, `factory-no-target-${role}`);
    await expect(page.getByText("Start with an approved target", { exact: true })).toBeVisible();
    const intro = page.getByRole("region", { name: "From report to verified result" });
    await intro.getByRole("button", { name: role === "owner" ? "Set up approved target" : "View reports" }).click();
    await expect(page).toHaveURL(role === "owner" ? /tab=targets/ : /tab=reports/);
  });
}

test("every stage opens its existing workflow and clears irrelevant record state", async ({ page }) => {
  await open(page);
  for (const [label, tab, text] of [
    ["Approved targets", "targets", "Synthetic targets destination"],
    ["Open reports", "reports", "Synthetic reports destination"],
    ["Review requests", "queue", "Synthetic queue destination"],
    ["Open worker pairing", "worker", "Synthetic worker destination"],
    ["Inspect runs", "runs", "Synthetic runs destination"],
    ["Open verification in Runs", "runs", "Synthetic runs destination"],
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
    await expect(page.getByRole("heading", { name: text, exact: true })).toBeVisible();
    await factoryLink(page).click();
  }
  await page.getByRole("button", { name: "Open pending run synthetic_factory_awaiting_approval_0", exact: true }).click();
  await expect(page).toHaveURL(/tab=queue&run=synthetic_factory_awaiting_approval_0/);
  await expect(page.getByText("Exact record: synthetic_factory_awaiting_approval_0", { exact: true })).toBeVisible();
  await factoryLink(page).click();
  await page.getByRole("button", { name: "Open pending run synthetic_factory_queued_0", exact: true }).click();
  await expect(page).toHaveURL(/tab=queue&run=synthetic_factory_queued_0/);
  await page.getByRole("button", { name: "Hold pending change" }).click();
  await expect(factoryLink(page)).toHaveAttribute("aria-disabled", "true");
  await factoryLink(page).dispatchEvent("click");
  await expect(page).toHaveURL(/tab=queue&run=synthetic_factory_queued_0/);
});

test("Factory is available from keyboard workspace search", async ({ page }) => {
  await open(page, "factory-ready", "overview");
  const search = page.getByRole("combobox", { name: "Search workspace", exact: true });
  await search.fill("factory");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Factory", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/tab=factory/);
});

test("pending windows are bounded and never presented as team totals or worker readiness", async ({ page }) => {
  await open(page, "factory-many");
  await expect(page.getByText("50+ awaiting approval in the oldest-50 window.", { exact: true })).toBeVisible();
  await expect(page.getByText("50+ queued in the oldest-50 window. Check worker heartbeats above for reported availability.", { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Factory pending runs" }).getByRole("listitem")).toHaveCount(10);
  await expect(page.getByText(/Additional requests are omitted here/)).toBeVisible();
  await expect(page.getByText(/Hosted execution is not available yet/)).toBeVisible();
  await page.getByRole("button", { name: "Inspect factory transport" }).click();
  const value = JSON.parse(await page.getByLabel("Factory transport", { exact: true }).innerText());
  expect(value.writes).toBe(0);
  expect(value.queries).toEqual([`dispatch:overview:${team}`, `reports:list:${team}`, `runs:queue:${team}`, `targets:list:${team}`]);
});

for (const [scenario, heading] of [["factory-dispatch", "Waiting for approved work"], ["factory-dispatch-stale", "Heartbeat stale, presence unconfirmed"], ["factory-dispatch-expired", "Access expired"], ["factory-dispatch-stopped", "Stopped"], ["factory-dispatch-busy", "Run in progress"]]) {
  test(`${scenario} shows reported availability and durable outcomes without executing`, async ({ page }) => {
    await open(page, scenario);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.getByText("1 of 2 session claims consumed.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Completed, inspect assertions" })).toBeVisible();
    if (scenario.includes("busy")) {
      await expect(page.getByText(/Last recorded stage: Cleaning up browser session/)).toBeVisible();
      await page.getByRole("button", { name: "Inspect active run" }).click();
      await expect(page).toHaveURL(/tab=runs&run=synthetic_active_run/);
    } else {
      await page.getByRole("button", { name: "Inspect recorded run" }).click();
      await expect(page).toHaveURL(/tab=runs&run=synthetic_completed_run/);
    }
    await page.getByRole("button", { name: "Inspect factory transport" }).click();
    expect(JSON.parse(await page.getByLabel("Factory transport", { exact: true }).innerText()).writes).toBe(0);
  });
}

test("missing dispatch backend hides execution data while preserving read-only workflow navigation", async ({ page }) => {
  await open(page, "factory-error-dispatch");
  await expect(page.getByText(/Worker availability is unavailable/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Execution workers" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "From report to verified result" })).toBeVisible();
});

test("heartbeat age updates without a backend mutation or automatic run expiry", async ({ page }) => {
  await page.clock.install();
  await open(page, "factory-dispatch-busy");
  await page.clock.fastForward(1100);
  await expect(page.getByRole("heading", { name: "Run in progress", exact: true })).toBeVisible();
  await page.clock.fastForward(46_000);
  await expect(page.getByRole("heading", { name: "Heartbeat stale, presence unconfirmed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Inspect active run" })).toBeVisible();
  await page.getByRole("button", { name: "Fail factory queries" }).click();
  await expect(page.getByRole("list", { name: "Execution workers" })).toHaveCount(0);
});

for (const theme of ["light", "dark"]) for (const width of [1440, 390, 320]) {
  test(`dispatch worker rows in ${theme} at ${width}px preserve layout and exact-run access`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    await open(page, "factory-dispatch-busy");
    await expect(page.getByRole("heading", { name: "Run in progress", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await mkdir(".impeccable/review/dispatch", { recursive: true });
    await page.screenshot({ path: `.impeccable/review/dispatch/${theme}-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Inspect active run" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/tab=runs&run=synthetic_active_run/);
  });
}

for (const scenario of ["factory-error", "factory-error-targets", "factory-error-reports", "factory-error-runs", "factory-foreign-target", "factory-foreign-report", "factory-foreign-run", "factory-foreign-dispatch"]) {
  test(`${scenario} hides team records and gives safe recovery guidance`, async ({ page }) => {
    await open(page, scenario);
    await expect(page.getByRole("heading", { name: "Factory unavailable" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("reload the workspace");
    await expect(page.getByRole("list", { name: "Factory pending runs" })).toHaveCount(0);
    await expect(page.getByText(/Synthetic raw provider error|synthetic_foreign_team/)).toHaveCount(0);
  });
}

test("loading and reactive query failure discard previous records and actions", async ({ page }) => {
  await open(page, "factory-loading");
  await expect(page.getByRole("status").filter({ hasText: "Loading approved targets" })).toBeVisible();
  await expect(page.locator(".factory-workspace button:enabled")).toHaveCount(0);
  await open(page);
  await page.getByRole("button", { name: "Reload factory queries" }).click();
  await expect(page.getByRole("list", { name: "Factory pending runs" })).toHaveCount(0);
  await expect(page.locator(".factory-workspace button:enabled")).toHaveCount(0);
  await open(page);
  await page.getByRole("button", { name: "Fail factory queries" }).click();
  await expect(page.getByRole("heading", { name: "Factory unavailable" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Factory pending runs" })).toHaveCount(0);
});

test("team switches, membership removal, demotion and session loss hide obsolete records", async ({ page }) => {
  await open(page);
  await page.getByRole("combobox", { name: "Current team" }).click();
  await page.getByRole("option", { name: /Synthetic other team/ }).click();
  await expect(page).toHaveURL(/team=synthetic_factory_other&tab=factory/);
  await expect(page.getByRole("heading", { name: "Synthetic navigation report awaiting_approval 0", exact: true })).toHaveCount(0);
  await expect(page.getByText(/No pending runs in these queue windows/)).toBeVisible();
  await open(page);
  await page.getByRole("button", { name: "Demote factory role" }).click();
  await expect(page.getByText("Review your team's work", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open worker pairing", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove factory membership" }).click();
  await expect(page.getByRole("heading", { name: "From report to verified result" })).toHaveCount(0);
  for (const action of ["Lose factory session", "Lose factory connection"]) {
    await open(page);
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("heading", { name: "From report to verified result" })).toHaveCount(0);
    await expect(factoryLink(page)).toHaveCount(0);
  }
});

test("unavailable worker controls, self-approval and missing context have explicit guidance", async ({ page }) => {
  await open(page, "factory-no-worker");
  await expect(page.getByText("Worker pairing is unavailable in this workspace.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open worker pairing" })).toHaveCount(0);
  await open(page, "factory-awaiting");
  await expect(page.getByText("Plans are waiting for independent approval", { exact: true })).toBeVisible();
  await open(page, "factory-self");
  await expect(page.getByRole("list", { name: "Factory pending runs" })).toContainText("A different admin or owner must approve it.");
  await open(page, "factory-invalid-context");
  await expect(page.getByRole("list", { name: "Factory pending runs" })).toContainText("Plan context unavailable.");
});

for (const theme of ["light", "dark"]) for (const width of [1440, 1024, 390, 320]) {
  test(`Factory ${theme} at ${width}px keeps navigation, literal text and controls accessible`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    await open(page, "factory-long");
    await expect(page.getByRole("heading", { name: "Factory", exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Factory pending runs" })).toContainText("<img src=x onerror=alert(1)>");
    await expect(page.locator(".factory-workspace img")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width < 768) {
      await page.getByRole("button", { name: "Navigation", exact: true }).click();
      const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
      const link = drawer.getByRole("link", { name: "Factory", exact: true });
      await expect(link).toHaveAttribute("aria-current", "page");
      await link.focus(); await page.keyboard.press("Enter");
      await expect(drawer).not.toBeVisible();
      await expect(page.getByRole("heading", { name: "Factory", exact: true })).toBeFocused();
    }
    await mkdir(".impeccable/review/factory", { recursive: true });
    await page.screenshot({ path: `.impeccable/review/factory/${theme}-${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
