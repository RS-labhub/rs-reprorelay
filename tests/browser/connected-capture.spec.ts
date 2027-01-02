import { expect, test } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("a missing captures:context is recoverable without a runtime exception or writes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/favicon.ico", route => route.fulfill({ status: 204 }));
  await page.goto(`${base}?scenario=capture-connected-missing`);
  await expect(page.getByRole("heading", { name: "Session capture unavailable", exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/Could not find public function|raw provider payload/);
  await expect(page.getByRole("button", { name: "Open approved target", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Connected capture mutation count")).toHaveText("0");
  await page.getByRole("button", { name: "Restore capture subscription", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Record a session", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Returned to saved report", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("query denial, loading and disconnection discard capture consent and retain a way back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}?scenario=capture-connected-loading`);
  await expect(page.getByRole("status").filter({ hasText: "Checking current capture permissions" })).toBeVisible();
  await page.getByRole("button", { name: "Restore capture subscription", exact: true }).click();
  const consent = page.getByRole("checkbox", { name: /I consent to click-only capture/ });
  await consent.check();
  await page.getByRole("button", { name: "Simulate capture query denial", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Session capture unavailable", exact: true })).toBeVisible();
  await expect(consent).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("synthetic private details");
  await page.getByRole("button", { name: "Restore capture subscription", exact: true }).click();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.getByRole("button", { name: "Simulate capture query loading", exact: true }).click();
  await expect(consent).toHaveCount(0);
  await page.getByRole("button", { name: "Restore capture subscription", exact: true }).click();
  await expect(consent).not.toBeChecked();
  await page.getByRole("button", { name: "Disconnect capture transport", exact: true }).click();
  await expect(consent).toHaveCount(0);
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Returned to saved report", exact: true })).toBeVisible();
  await expect(page.getByLabel("Connected capture mutation count")).toHaveText("0");
  expect(errors).toEqual([]);
});
