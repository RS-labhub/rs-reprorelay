import { expect, test, type Page } from "@playwright/test";

const base = "http://127.0.0.1:" + (process.env.REPRORELAY_UI_FIXTURE_PORT || 3103) + "/";
const team = "synthetic_first_team";
const report = "synthetic_first_report";
const run = "synthetic_first_run";
const location = (tab: string, record = "", scenario = "first-visit") => base + "?scenario=" + scenario + "&team=" + team + "&tab=" + tab + (record ? "&" + (tab === "reports" ? "report" : "run") + "=" + record : "");
const main = (page: Page) => page.getByRole("main");

test("an overview issue opens its exact authorized run and survives refresh without writes", async ({ page }) => {
  await page.goto(location("overview", "", "first-visit-issues"));
  await page.getByRole("button", { name: "Inspect run synthetic_first_older_run", exact: true }).click();
  await expect(page).toHaveURL(/tab=runs.*run=synthetic_first_older_run/);
  await expect(main(page)).toContainText("Assertion mismatch");
  await page.reload();
  await expect(main(page)).toContainText("Assertion mismatch");
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page).toHaveURL(/report=synthetic_first_older_report/);
  await expect(page.getByLabel("Journey writes")).toHaveText("0");
});
async function newReport(page: Page, scenario = "first-visit-empty") {
  await page.goto(base + "?scenario=" + scenario + "&team=" + team);
  await page.getByRole("button", { name: "New report", exact: true }).click();
  await page.getByRole("combobox", { name: "Approved target", exact: true }).click();
  await page.getByRole("option").filter({ hasText: "Synthetic issue tracker" }).click();
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Menu fails to open");
  await page.getByRole("textbox", { name: "Bug description", exact: true }).fill("Click Menu. Expected Projects in the navigation panel.");
}

test("a first visit connects report creation, an exact approval request and the source report", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", request => { if (!request.url().startsWith(base)) outside.push(request.url()); });
  await newReport(page);
  await page.getByRole("button", { name: "Save report", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Menu fails to open", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/report=synthetic_first_created_report/);
  await page.getByRole("textbox", { name: "Test ID for action 1", exact: true }).fill("navigation");
  await page.getByRole("textbox", { name: "Expected text for action 1", exact: true }).fill("Projects");
  await page.getByRole("button", { name: "Validate and preview" }).click();
  await page.getByRole("button", { name: "Request independent approval" }).click();
  await expect(page.getByRole("heading", { name: "Plan requested, awaiting approval" })).toBeVisible();
  await page.getByRole("button", { name: "Open request", exact: true }).click();
  await expect(page).toHaveURL(/tab=runs.*run=synthetic_first_requested_run/);
  await expect(main(page)).toContainText("a different admin or owner reviews");
  await page.getByRole("button", { name: "Review in approval queue" }).click();
  await expect(main(page)).toContainText("You requested this run");
  await expect(page.getByRole("button", { name: "Approve and queue" })).toBeDisabled();
  await page.getByRole("button", { name: "Open run", exact: true }).click();
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Menu fails to open", exact: true })).toBeVisible();
  await expect(page.getByLabel("Journey writes")).toHaveText("2");
  expect(outside).toEqual([]);
});

test("an independent approval receipt opens the same queued run and report", async ({ page }) => {
  await page.goto(location("queue", run));
  await page.getByRole("checkbox", { name: /I reviewed this exact origin/ }).check();
  await page.getByRole("button", { name: "Approve and queue", exact: true }).click();
  await page.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await expect(main(page)).toContainText("Run approved and queued");
  await page.getByRole("button", { name: "Open run", exact: true }).click();
  await expect(page).toHaveURL(/tab=runs.*run=synthetic_first_run/);
  await expect(main(page)).toContainText("must pick up this approved plan");
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page).toHaveURL(/tab=reports.*report=synthetic_first_report/);
  await expect(page.getByRole("heading", { name: "Navigation panel does not open", exact: true })).toBeVisible();
  await expect(page.getByLabel("Journey writes")).toHaveText("1");
});

test("authorized exact records outside recent lists survive refresh and link back without writes", async ({ page }) => {
  await page.goto(location("reports", "synthetic_first_older_report"));
  await expect(page.getByRole("heading", { name: "Older navigation report", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Older navigation report", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open run", exact: true }).click();
  await expect(page).toHaveURL(/run=synthetic_first_older_run/);
  await page.reload();
  await expect(main(page)).toContainText("Assertion mismatch");
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page).toHaveURL(/report=synthetic_first_older_report/);
  await expect(page.getByLabel("Journey writes")).toHaveText("0");
});

test("the same run updates next-actor guidance through waiting, queued, running and finished", async ({ page }) => {
  await page.goto(location("runs", run));
  await expect(main(page)).toContainText("a different admin or owner reviews");
  await page.getByRole("button", { name: "Mark queued", exact: true }).click();
  await expect(main(page)).toContainText("must pick up this approved plan");
  await page.getByRole("button", { name: "Mark running", exact: true }).click();
  await expect(main(page)).toContainText("wait for the worker to record");
  await page.getByRole("button", { name: "Mark completed", exact: true }).click();
  await expect(main(page)).toContainText("review the recorded assertions");
  await expect(main(page)).toContainText("Assertion mismatch");
  await expect(main(page).getByRole("region", { name: "Run outcome", exact: true })).toContainText("Images in assertion resultsNot recorded");
  await expect(main(page).getByRole("list", { name: "Unmet expectations" })).toContainText("Observed textNot recorded");
  await expect(page).toHaveURL(/run=synthetic_first_run/);
  await expect(page.getByLabel("Journey writes")).toHaveText("0");
});

test("unavailable and foreign record links hide their contents and keep a route back", async ({ page }) => {
  await page.goto(location("reports", "synthetic_missing_report"));
  await expect(main(page).getByRole("alert")).toContainText("This report or your access is no longer available");
  await expect(main(page)).not.toContainText("Navigation panel does not open");
  await page.goto(location("runs", "synthetic_missing_run"));
  await expect(page.getByRole("heading", { name: "Run inspection unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to report", exact: true })).toHaveCount(0);
  await page.goto(location("runs", run).replace("team=" + team, "team=synthetic_first_other_team"));
  await expect(page.getByRole("heading", { name: "Run inspection unavailable" })).toBeVisible();
  await expect(main(page)).not.toContainText("Navigation panel does not open");
  await page.goto(location("reports", report).replace("team=" + team, "team=synthetic_first_other_team"));
  await expect(main(page).getByRole("alert")).toContainText("not available in the selected team");
  await page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true }).click();
  await expect(page).not.toHaveURL(/report=/);
  await expect(main(page)).toContainText("No bug reports yet");
  await expect(main(page)).not.toContainText("Raw transport");
});

test("team, role and account changes discard selection before another record is shown", async ({ page }) => {
  for (const action of ["Demote journey role", "Change journey account"]) {
    await page.goto(location("runs", run));
    await expect(page.getByRole("heading", { name: "Run details", exact: true })).toBeVisible();
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("heading", { name: "Run history", exact: true })).toBeVisible();
    await expect(page).not.toHaveURL(/run=/);
  }
  await page.goto(location("reports", report));
  await page.getByRole("combobox", { name: "Current team" }).click();
  await page.getByRole("option").filter({ hasText: "Platform team" }).click();
  await expect(main(page)).not.toContainText("Navigation panel does not open");
  await expect(page).not.toHaveURL(/report=/);
  await page.goto(location("runs", run));
  await page.getByRole("button", { name: "Remove journey memberships" }).click();
  await expect(page).not.toHaveURL(/team=|run=/);
  await expect(main(page)).not.toContainText("Navigation panel does not open");
});

test("session, connection and query loss hide record contents and obsolete links", async ({ page }) => {
  for (const action of ["Lose journey session", "Lose journey connection"]) {
    await page.goto(location("runs", run));
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(main(page)).not.toContainText("Navigation panel does not open");
    await expect(page).not.toHaveURL(/run=/);
    await page.getByRole("button", { name: "Restore journey access" }).click();
    await expect(page.getByRole("heading", { name: "Run details", exact: true })).toHaveCount(0);
  }
  await page.goto(location("runs", run));
  await page.getByRole("button", { name: "Reload journey queries" }).click();
  await expect(page.getByRole("button", { name: "Back to report" })).toHaveCount(0);
  await expect(main(page)).not.toContainText("Navigation panel does not open");
  await page.getByRole("button", { name: "Deny journey queries" }).click();
  await expect(page.getByRole("heading", { name: "Run inspection unavailable" })).toBeVisible();
  await expect(main(page)).not.toContainText("Raw transport");
});

for (const kind of ["pending", "uncertain"]) {
  test(kind + " writes lock workspace navigation and prevent duplicate report saves", async ({ page }) => {
    await newReport(page, "first-visit-empty-" + kind);
    await page.getByRole("button", { name: "Save report", exact: true }).click();
    await expect(page.getByLabel("Journey writes")).toHaveText("1");
    await expect(page.getByRole("button", { name: /Save report|Saving report/ })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Discard draft", exact: true })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("link", { name: "Runs", exact: true }).filter({ visible: true })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("combobox", { name: "Current team" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeDisabled();
    if (kind === "pending") {
      await page.getByRole("button", { name: "Resolve journey write" }).click();
      await expect(page.getByRole("heading", { name: "Menu fails to open", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true })).not.toHaveAttribute("aria-disabled", "true");
    } else {
      await expect(main(page).getByRole("alert")).toContainText("may have been saved");
    }
    await expect(page.getByLabel("Journey writes")).toHaveText("1");
  });
}

test("the selected-team overview keeps the main action ahead of expanded team permissions in both themes", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "?scenario=first-visit&team=" + team);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      await expect(page.getByRole("button", { name: "New report", exact: true })).toBeVisible();
      const permissions = page.getByRole("heading", { name: "Your team permissions", exact: true });
      await expect(permissions).toBeVisible();
      const action = await page.getByRole("button", { name: "New report", exact: true }).boundingBox();
      const details = await permissions.boundingBox();
      expect(action!.y + action!.height).toBeLessThan(details!.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: "artifacts/first-visit-overview-" + width + "-" + theme + ".png" });
    }
  }
});
