import { expect, test } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("the shipped report connector persists edits and waits for deletion acknowledgement despite a reactive missing report", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}?scenario=reports-connected-ready`);
  await page.getByRole("button", { name: "Open report Synthetic connected bug", exact: true }).click();
  await page.getByRole("button", { name: "Edit report", exact: true }).click();
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Corrected connected title");
  await page.getByRole("textbox", { name: "Bug description", exact: true }).fill("Corrected connected description");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Corrected connected title", exact: true })).toBeVisible();
  await expect(page.locator(".report-description")).toHaveText("Corrected connected description");
  await page.getByRole("button", { name: "Delete report", exact: true }).click();
  await page.getByRole("button", { name: "Confirm report deletion", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("This report or your access is no longer available");
  await expect(page.getByLabel("Connected report navigation lock")).toHaveText("true");
  await expect(page.getByRole("heading", { name: "No bug reports yet", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Acknowledge synthetic report deletion", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No bug reports yet", exact: true })).toBeVisible();
  await expect(page.getByLabel("Connected report navigation lock")).toHaveText("false");
  await expect(page.getByLabel("Connected report writes")).toHaveText("2");
  expect(errors).toEqual([]);
});

test("missing report mutations give sanitized recovery and preserve the saved report", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}?scenario=reports-connected-missing`);
  await page.getByRole("button", { name: "Open report Synthetic connected bug", exact: true }).click();
  await page.getByRole("button", { name: "Edit report", exact: true }).click();
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Unconfirmed title");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("The change was not confirmed");
  await expect(page.getByRole("heading", { name: "Synthetic connected bug", exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/Could not find public function|raw provider payload/);
  await expect(page.getByLabel("Connected report writes")).toHaveText("1");
  expect(errors).toEqual([]);
});
