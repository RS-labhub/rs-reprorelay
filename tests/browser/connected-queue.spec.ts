import { expect, test } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("the actual connected query handles a missing public function without throwing, leaking raw errors, or mutating", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}?scenario=queue-connected-missing`);
  await expect(page.getByRole("heading", { name: "Approval queue unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reload workspace", exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("raw provider payload");
  await expect(page.locator("body")).not.toContainText("Could not find public function");
  await expect(page.getByRole("button", { name: /Review run|Approve and queue|Cancel run/ })).toHaveCount(0);
  await expect(page.getByLabel("Connected mutation count", { exact: true })).toHaveText("0");
  expect(errors).toEqual([]);
});

test("connected queue subscription errors remove cached review and confirmation, then recover reactively", async ({ page }) => {
  const errors: string[] = [];
  const external: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.goto(`${base}?scenario=queue-connected-success`);
  await page.getByRole("button", { name: "Review run synthetic_connected_run", exact: true }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Approve and queue", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Simulate query denial", includeHidden: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.getByRole("heading", { name: "Approval queue unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Synthetic connected report", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Connected navigation lock", { exact: true })).toHaveText("unlocked");
  await page.getByRole("button", { name: "Restore queue subscription", exact: true }).click();
  await expect(page.getByRole("button", { name: "Review run synthetic_connected_run", exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Connected mutation count", { exact: true })).toHaveText("0");
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test("the connected query distinguishes pending data from an empty or failed queue", async ({ page }) => {
  await page.goto(`${base}?scenario=queue-connected-loading`);
  await expect(page.getByRole("status").filter({ hasText: "Loading pending runs" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No runs awaiting approval", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore queue subscription", exact: true }).click();
  await expect(page.getByRole("button", { name: "Review run synthetic_connected_run", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Simulate missing function", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Approval queue unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Pending queue runs", exact: true })).toHaveCount(0);
});
