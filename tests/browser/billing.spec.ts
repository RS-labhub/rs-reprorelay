import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("overview expenses link to Billing in Settings, persist on reload and never write", async ({ page }) => {
  const external: string[] = [];
  page.on("request", request => { if (!request.url().startsWith(base) && !request.url().startsWith("data:")) external.push(request.url()); });
  await page.goto(`${base}?scenario=billing-overview`);
  const summary = page.getByRole("region", { name: "Current expenses" });
  await expect(summary).toContainText("$2.50 USD");
  await expect(summary).toContainText("$5.00 USD");
  await expect(summary).toContainText("not invoiced charges");
  await page.getByRole("button", { name: "Inspect billing queries" }).click();
  await expect(page.getByLabel("Billing queries")).not.toContainText("spendingHistory");
  await page.getByRole("button", { name: "View billing in Settings" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Billing", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/tab=billing/);
  await expect(page.getByRole("region", { name: "Run cost history" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Billing", exact: true }).first()).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Billing", exact: true })).toBeVisible();
  await expect(page.getByLabel("Billing writes")).toHaveText("0");
  expect(external).toEqual([]);
});

for (const role of ["owner", "admin", "developer", "viewer"]) {
  test(`${role} can read costs, page through all history and inspect the exact run`, async ({ page }) => {
    await page.goto(`${base}?scenario=billing-${role}`);
    const history = page.getByRole("region", { name: "Run cost history" });
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await expect(history).toContainText("Failed");
    await expect(history).toContainText("Failed and expired runs still count");
    await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await page.getByRole("button", { name: "Older requests" }).click();
    await expect(history.getByRole("listitem")).toHaveCount(1);
    await expect(history).toContainText("$0.000001 USD");
    await expect(history).toContainText("End of recorded history");
    await expect(page.getByRole("button", { name: "Older requests" })).toBeDisabled();
    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await page.getByRole("button", { name: "Inspect cost for run synthetic_billing_run_2" }).click();
    await expect(page).toHaveURL(/tab=runs&run=synthetic_billing_run_2/);
    await expect(page.getByRole("heading", { name: "Runs", exact: true })).toBeFocused();
    await expect(page.getByLabel("Billing writes")).toHaveText("0");
  });
}

test("empty reservation pages can reach older costs and empty history does not invent expenses", async ({ page }) => {
  await page.goto(`${base}?scenario=billing-empty-page`);
  await expect(page.getByText("No reservations in this page of requests.")).toBeVisible();
  await page.getByRole("button", { name: "Older requests" }).click();
  await expect(page.getByRole("list", { name: "Run cost reservations" }).getByRole("listitem")).toHaveCount(1);
  await page.goto(`${base}?scenario=billing-empty`);
  await expect(page.getByText("No run cost reservations recorded.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Current expenses" })).toContainText("$2.50 USD");
  await expect(page.getByText(/Page amounts may differ from the team balance/)).toBeVisible();
});

test("zero, unknown and exhausted balances retain distinct honest states", async ({ page }) => {
  const summary = page.getByRole("region", { name: "Current expenses" });
  await page.goto(`${base}?scenario=billing-zero`);
  await expect(summary).toContainText("$0.00 USD");
  await expect(summary).toContainText("No run costs reserved yet.");
  await page.goto(`${base}?scenario=billing-unknown`);
  await expect(summary).toContainText("needs reconciliation");
  await expect(summary.locator("dd").filter({ hasText: "Unavailable" })).toHaveCount(2);
  await expect(summary).not.toContainText("$0.00");
  await page.goto(`${base}?scenario=billing-exhausted`);
  await expect(summary).toContainText("Additional runs are blocked.");
  await expect(summary).toContainText("The allowance does not reset.");
  await page.goto(`${base}?scenario=billing-invalid-reservation`);
  await expect(page.getByRole("list", { name: "Run cost reservations" })).toContainText("Amount unavailable");
  await expect(page.getByRole("list", { name: "Run cost reservations" })).toContainText("at an unavailable time");
});

test("missing reads, loading and foreign billing responses withhold data and raw errors", async ({ page }) => {
  for (const scenario of ["billing-summary-error", "billing-history-error", "billing-foreign-summary", "billing-foreign-history", "billing-foreign-row"]) {
    await page.goto(`${base}?scenario=${scenario}`);
    const summaryFailure = scenario === "billing-summary-error" || scenario === "billing-foreign-summary";
    const region = page.getByRole("region", { name: summaryFailure ? "Current expenses" : "Run cost history" });
    await expect(region.getByRole("alert")).toBeVisible();
    await expect(region.getByRole("listitem")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(/Synthetic raw|synthetic_other_billing_team/);
  }
  await page.goto(`${base}?scenario=billing-loading`);
  await expect(page.getByText("Loading team expenses…")).toBeVisible();
  await expect(page.getByText("Loading cost history…")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(0);
});

test("reactive failures clear earlier costs and page rows, then permit read-only recovery", async ({ page }) => {
  await page.goto(`${base}?scenario=billing`);
  const list = page.getByRole("list", { name: "Run cost reservations" });
  await expect(list).toBeVisible();
  await page.getByRole("button", { name: "Older requests" }).click();
  await expect(list).toContainText("synthetic_billing_run_3");
  await page.getByRole("button", { name: "Deny billing history", exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Run cost history" }).getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Restore billing reads" }).click();
  await expect(list).toContainText("synthetic_billing_run_3");
  await page.getByRole("button", { name: "Load billing reads" }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Current expenses" })).not.toContainText("$2.50");
  await page.getByRole("button", { name: "Restore billing reads" }).click();
  await expect(list).toBeVisible();
  await page.getByRole("button", { name: "Deny billing reads", exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/synthetic_billing_run_|Synthetic raw/);
});

test("team, role, membership, session and connection changes dispose billing context", async ({ page }) => {
  await page.goto(`${base}?scenario=billing`);
  await page.getByRole("button", { name: "Older requests" }).click();
  await page.getByRole("button", { name: "Change billing role" }).click();
  await expect(page.getByRole("list", { name: "Run cost reservations" })).toContainText("synthetic_billing_run_1");
  await expect(page.getByRole("list", { name: "Run cost reservations" })).not.toContainText("synthetic_billing_run_3");
  await page.getByRole("combobox", { name: "Current team" }).first().click();
  await page.getByRole("option", { name: /Other synthetic team/ }).click();
  await expect(page.getByText("No run costs reserved yet.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Run cost reservations" })).toHaveCount(0);
  for (const action of ["Remove billing membership", "Lose billing session", "Lose billing connection"]) {
    await page.goto(`${base}?scenario=billing`);
    await expect(page.getByRole("list", { name: "Run cost reservations" })).toBeVisible();
    await page.getByRole("button", { name: action }).click();
    await expect(page.getByRole("region", { name: "Current expenses" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Run cost history" })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("synthetic_billing_run_");
  }
});

test("workspace locks prevent billing pagination, record inspection and sidebar changes", async ({ page }) => {
  await page.goto(`${base}?scenario=billing`);
  await page.getByRole("button", { name: "Lock billing navigation" }).click();
  for (const button of await page.getByRole("region", { name: "Run cost history" }).getByRole("button").all()) await expect(button).toBeDisabled();
  const overview = page.getByRole("link", { name: "Overview", exact: true }).first();
  await expect(overview).toHaveAttribute("aria-disabled", "true");
  await overview.dispatchEvent("click");
  await expect(page).toHaveURL(/tab=billing/);
  await expect(page.getByRole("heading", { name: "Billing", exact: true })).toBeVisible();
});

test("billing and overview expenses fit both themes and shipped widths with keyboard access", async ({ page }) => {
  test.setTimeout(60000);
  await mkdir(".impeccable/review/billing", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const surface of ["billing-long", "billing-overview"]) {
      await page.goto(`${base}?scenario=${surface}`);
      for (const theme of ["light", "dark"]) {
        await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
        await expect(page.getByRole("region", { name: "Current expenses" })).toContainText("$2.50 USD");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (width === 1440 || width === 320) await page.screenshot({ path: `.impeccable/review/billing/${surface}-${theme}-${width}.png`, fullPage: true, animations: "disabled" });
      }
    }
  }
  await page.getByRole("button", { name: "View billing in Settings" }).focus();
  await expect(page.getByRole("button", { name: "View billing in Settings" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Billing", exact: true })).toBeFocused();
  expect(errors).toEqual([]);
});
