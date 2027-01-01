import { expect, test } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
test("requires exact selection attestation and a keyboard-accessible consequence confirmation", async ({ page }) => {
  await page.goto(`${base}?scenario=artifact-upload`);
  await expect(page.getByRole("heading", { name: "Authorize screenshot delivery" })).toBeVisible();
  await expect(page.getByText("BBBB-BBBB-BBBB", { exact: true })).toBeVisible();
  const review = page.getByRole("button", { name: "Review delivery authorization" });
  await expect(review).toBeDisabled();
  await page.getByRole("checkbox").check(); await review.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();
  await expect(page.getByLabel("Artifact authorizations")).toHaveText("0");
  await review.click(); await page.getByRole("button", { name: "Confirm artifact authorization" }).click();
  await expect(page.getByLabel("Artifact authorizations")).toHaveText("1");
  await expect(page.getByText(/Authorization is recorded/)).toBeVisible();
});
test("an uncertain approval hides further actions and never displays provider text or retries", async ({ page }) => {
  await page.goto(`${base}?scenario=artifact-uncertain`);
  await page.getByRole("checkbox").check(); await page.getByRole("button", { name: "Review delivery authorization" }).click();
  await page.getByRole("button", { name: "Confirm artifact authorization" }).click();
  await expect(page.getByText(/Approval may have been saved/)).toBeVisible();
  await expect(page.getByLabel("Artifact authorizations")).toHaveText("1");
  await expect(page.getByText("Sensitive synthetic provider text")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review delivery authorization" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm artifact authorization" })).toHaveCount(0);
});
test("reconciliation is explicitly read only and revocation requires confirmation", async ({ page }) => {
  await page.goto(`${base}?scenario=artifact-reconcile`);
  await expect(page.getByRole("heading", { name: "Reconcile screenshot delivery" })).toBeVisible();
  await expect(page.getByText(/It cannot upload an image/)).toBeVisible();
  await page.getByRole("checkbox").check(); await page.getByRole("button", { name: "Review reconciliation access" }).click();
  await page.getByRole("button", { name: "Confirm artifact authorization" }).click();
  await page.getByRole("button", { name: "Revoke delivery access" }).click();
  await expect(page.getByLabel("Artifact revocations")).toHaveText("0");
  await page.getByRole("button", { name: "Confirm access revocation" }).click();
  await expect(page.getByLabel("Artifact revocations")).toHaveText("1");
  await expect(page.getByText("This grant was revoked.")).toBeVisible();
});
for (const theme of ["light", "dark"]) test(`approval retains the workspace design at narrow widths in ${theme} mode`, async ({ page }) => {
  await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${base}?scenario=artifact-upload`);
  await expect(page.getByRole("heading", { name: "Authorize screenshot delivery" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `artifacts/artifact-delivery-${theme}-320.png`, fullPage: true });
});
