import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("the integrated overview keeps its next action in the first viewport and separates activity at every width", async ({ page }) => {
  await mkdir("artifacts/overview-review", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}?scenario=overview-shell-owner`);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const action = (await page.getByRole("button", { name: "New report", exact: true }).boundingBox())!;
      expect(action.y + action.height).toBeLessThan(900);
      const next = (await page.getByRole("region", { name: "Report a bug", exact: true }).boundingBox())!;
      const issues = (await page.getByRole("region", { name: "Needs attention", exact: true }).boundingBox())!;
      const reports = (await page.getByRole("region", { name: "Recent reports", exact: true }).boundingBox())!;
      expect(issues.y - (next.y + next.height)).toBeGreaterThanOrEqual(20);
      if (width === 1440) {
        expect(Math.abs(issues.y - reports.y)).toBeLessThan(2);
        expect(reports.x - (issues.x + issues.width)).toBeGreaterThanOrEqual(20);
      } else {
        expect(reports.y - (issues.y + issues.height)).toBeGreaterThanOrEqual(20);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page.getByRole("button", { name: "Invite people", exact: true })).toBeVisible();
      await page.screenshot({ path: `artifacts/overview-review/shell-${theme}-${width}.png`, fullPage: true, animations: "disabled" });
    }
  }
  expect(errors).toEqual([]);
});

test("integrated overview keeps team details and permissions visible and exact navigation works", async ({ page }) => {
  await page.goto(`${base}?scenario=overview-shell-long-owner`);
  await expect(page.getByRole("heading", { name: "Team context", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your team permissions" })).toBeVisible();
  await expect(page.locator(".team-context-content").locator("xpath=ancestor::details")).toHaveCount(0);
  await expect(page.locator(".technical-value")).toHaveText("synthetic_overview_team");
  const copy = page.getByRole("button", { name: "Copy team ID", exact: true });
  await expect(copy).toBeVisible();
  await copy.focus();
  await expect(copy).toBeFocused();
  await page.getByText("5 recorded issues in this limited window", { exact: true }).click();
  await expect(page.getByText(/This is a limited history window, not the team’s total/)).toBeVisible();
  const issue = page.getByRole("list", { name: "Runs needing attention" }).getByRole("listitem").first();
  await issue.getByText("Run details", { exact: true }).click();
  await expect(issue).toContainText("synthetic_overview_run_1");
  await expect(issue.getByText(/Finished/)).toBeVisible();
  await page.getByRole("button", { name: "Inspect run synthetic_overview_run_1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Runs", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/tab=runs&run=synthetic_overview_run_1/);
});

test("the overview shows bounded recent team reports and routes to the exact selected record without writes", async ({ page }) => {
  const external: string[] = [];
  page.on("request", request => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.goto(`${base}?scenario=overview`);
  const recent = page.getByRole("list", { name: "Recent team reports" });
  await expect(recent.getByRole("listitem")).toHaveCount(5);
  await expect(recent.getByRole("listitem").first()).toContainText("Synthetic report 7");
  await expect(recent).not.toContainText("Synthetic report 1");
  await expect(page.getByText(/Up to five appear here; Reports lists up to 100/)).toBeVisible();
  await page.getByRole("button", { name: "Open report Synthetic report 6", exact: true }).click();
  await expect(page.getByLabel("Overview destination")).toHaveText("synthetic_overview_report_6");
  await page.getByRole("button", { name: "New report", exact: true }).click();
  await expect(page.getByLabel("Overview destination")).toHaveText("new-report");
  await page.getByRole("button", { name: "View reports", exact: true }).click();
  await expect(page.getByLabel("Overview destination")).toHaveText("reports");
  await page.getByRole("button", { name: "View run results", exact: true }).click();
  await expect(page.getByLabel("Overview destination")).toHaveText("runs");
  await page.getByRole("button", { name: "Inspect overview queries" }).click();
  await expect(page.getByLabel("Overview destination")).toHaveText("reports:list,runs:history,targets:list");
  await expect(page.getByLabel("Overview mutations")).toHaveText("0");
  expect(external).toEqual([]);
});

test("the next action follows current role and approved target availability", async ({ page }) => {
  for (const role of ["developer", "admin", "owner"] as const) {
    await page.goto(`${base}?scenario=overview-${role}`);
    await expect(page.getByRole("button", { name: "New report", exact: true })).toBeVisible();
    await page.goto(`${base}?scenario=overview-${role}-no-targets`);
    await expect(page.getByRole("button", { name: "New report", exact: true })).toHaveCount(0);
    if (role === "developer") {
      await expect(page.getByText(/Ask an admin or owner to register or enable an application/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Set up approved target" })).toHaveCount(0);
    } else {
      await page.getByRole("button", { name: "Set up approved target" }).click();
      await expect(page.getByLabel("Overview destination")).toHaveText("targets");
    }
  }
  await page.goto(`${base}?scenario=overview-viewer`);
  await expect(page.getByText(/Your viewer role keeps this workspace read-only/)).toBeVisible();
  await expect(page.getByRole("button", { name: /New report|Set up approved target/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View reports", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "View run results", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open report Synthetic report 7", exact: true })).toBeVisible();
});

test("overview leads with bounded recorded issues and exact-run inspection for viewers", async ({ page }) => {
  await page.goto(`${base}?scenario=overview-viewer`);
  const issues = page.getByRole("list", { name: "Runs needing attention" });
  await expect(issues.getByRole("listitem")).toHaveCount(5);
  for (const label of ["Assertion mismatch", "Execution failed", "Cleanup failed", "Lease expired (recorded)"]) await expect(issues).toContainText(label);
  await expect(page.getByText(/Overview shows up to five issues/)).toBeVisible();
  await expect(issues).toContainText("Synthetic navigation app");
  await page.getByRole("button", { name: "Inspect run synthetic_overview_run_4", exact: true }).click();
  await expect(page.getByLabel("Overview destination")).toHaveText("synthetic_overview_run_4");
  await expect(page.getByLabel("Overview mutations")).toHaveText("0");
});

test("partial, unavailable and loading issue history keep honest window wording and hide prior rows", async ({ page }) => {
  await page.goto(`${base}?scenario=overview-attention-partial`);
  await expect(page.getByRole("heading", { name: "No recorded issues in this window" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Older issues may be missing" })).toBeVisible();
  for (const scenario of ["overview-attention-error", "overview-attention-loading", "overview-foreign-issue"]) {
    await page.goto(`${base}?scenario=${scenario}`);
    await expect(page.getByRole("list", { name: "Runs needing attention" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New report", exact: true })).toBeVisible();
    if (scenario === "overview-attention-loading") await expect(page.getByRole("status").filter({ hasText: "Loading recorded issues" })).toBeVisible();
    else await expect(page.getByRole("alert")).toContainText("couldn’t load this team’s recorded issues");
    await expect(page.locator("main")).not.toContainText(/Synthetic raw provider payload|synthetic_foreign_team/);
  }
});

test("loading, empty, failed and foreign activity never invent data or expose stale actions", async ({ page }) => {
  await page.goto(`${base}?scenario=overview-empty`);
  await expect(page.getByRole("heading", { name: "No bug reports yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New report", exact: true })).toBeVisible();
  for (const scenario of ["overview-loading", "overview-error", "overview-foreign-report", "overview-foreign-target"]) {
    await page.goto(`${base}?scenario=${scenario}`);
    await expect(page.getByRole("list", { name: "Recent team reports" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /New report|View reports|View run results|Open report/ })).toHaveCount(0);
    if (scenario === "overview-loading") await expect(page.locator("main").getByRole("status")).toContainText("Loading this team’s reports");
    else await expect(page.getByRole("heading", { name: "Team activity unavailable" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/Synthetic raw provider payload|foreign_team/);
  }
});

test("live query loading and denial dispose previous content and recover from read-only subscriptions", async ({ page }) => {
  await page.goto(`${base}?scenario=overview`);
  await expect(page.getByRole("list", { name: "Recent team reports" })).toBeVisible();
  await page.getByRole("button", { name: "Simulate activity loading" }).click();
  await expect(page.getByRole("list", { name: "Recent team reports" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New report", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore activity" }).click();
  await expect(page.getByRole("list", { name: "Recent team reports" })).toBeVisible();
  await page.getByRole("button", { name: "Simulate activity error" }).click();
  await expect(page.getByRole("heading", { name: "Team activity unavailable" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Recent team reports" })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore activity" }).click();
  await expect(page.getByRole("list", { name: "Recent team reports" })).toBeVisible();
  await expect(page.getByLabel("Overview mutations")).toHaveText("0");
});

test("navigation locks and changes to role, team, session or connection hide ineligible overview context", async ({ page }) => {
  await page.goto(`${base}?scenario=overview`);
  await page.getByRole("button", { name: "Lock workspace navigation" }).click();
  await expect(page.getByRole("button", { name: "New report", exact: true })).toBeDisabled();
  for (const button of await page.locator("main button").all()) await expect(button).toBeDisabled();
  await page.goto(`${base}?scenario=overview`);
  await page.getByRole("button", { name: "Simulate viewer role" }).click();
  await expect(page.getByRole("button", { name: "New report", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View reports", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Switch overview team" }).click();
  await expect(page.getByRole("heading", { name: "No bug reports yet" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Synthetic report 7");
  for (const action of ["Simulate overview session loss", "Simulate overview connection loss"]) {
    await page.goto(`${base}?scenario=overview`);
    await page.getByRole("button", { name: action }).click();
    await expect(page.locator("main").getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: /New report|View reports|View run results|Open report/ })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("Synthetic report 7");
  }
});

test("both-theme overview actions and long report rows stay readable without overflow at shipped widths", async ({ page }) => {
  test.setTimeout(60_000);
  await mkdir(".impeccable/review/needs-attention", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}?scenario=overview-long`);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      await expect(page.getByRole("button", { name: "New report", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 1440 || width === 320) await page.screenshot({ path: `.impeccable/review/needs-attention/overview-${theme}-${width}.png`, fullPage: true, animations: "disabled" });
    }
  }
  await page.getByRole("button", { name: "New report", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Overview destination")).toHaveText("new-report");
  expect(errors).toEqual([]);
});
