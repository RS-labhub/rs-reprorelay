import { expect, test } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const title = "Synthetic panel issue 2";
const runId = "synthetic_issue_run_1";

async function inspectFailure(page: import("@playwright/test").Page, scenario = "notifications-details") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
  const link = page.getByRole("link", { name: `Inspect run for ${title}`, exact: true });
  await expect(link).toHaveAttribute("href", `/app?team=synthetic_notification_team&tab=runs&run=${runId}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`tab=runs&run=${runId}$`));
}

test("a personal failure notification opens the actual connected run details without marking read or replaying", async ({ page }) => {
  await inspectFailure(page);
  await expect(page.getByRole("heading", { name: "Run details", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  const outcome = page.getByRole("region", { name: "Run outcome", exact: true });
  await expect(outcome.getByRole("status")).toHaveText("Execution failed");
  await expect(outcome).toContainText("The failure record does not identify a browser step");
  await expect(outcome).toContainText("Not recorded");
  await expect(page.getByRole("list", { name: "Recorded run events", exact: true }).getByRole("listitem")).toHaveCount(4);
  await expect(page.getByRole("list", { name: "Run plan observations", exact: true }).getByText("Mismatch", { exact: true })).toHaveCount(0);
  await page.getByText("Run identifiers and attribution", { exact: true }).click();
  await expect(page.getByText(runId, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
  const row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(row.getByText("Unread", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Inspect write count", exact: true }).click();
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("0");
});

for (const scenario of ["notifications-details-denied", "notifications-details-foreign"]) {
  test(`${scenario} withholds the failure details reached through an inbox link`, async ({ page }) => {
    await inspectFailure(page, scenario);
    await expect(page.getByRole("heading", { name: "Run inspection unavailable", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Run outcome", exact: true })).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Run plan observations", exact: true })).toHaveCount(0);
    await expect(page.getByText(/raw provider|FORBIDDEN/)).toHaveCount(0);
    await page.getByRole("button", { name: "Inspect write count", exact: true }).click();
    await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("0");
  });
}

test("loss of exact-run access hides the cached failure after notification navigation", async ({ page }) => {
  await inspectFailure(page);
  await expect(page.getByRole("region", { name: "Run outcome", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Fail notification query", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Run inspection unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Run outcome", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: title, exact: true })).toHaveCount(0);
});
