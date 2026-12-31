import { expect, test } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("local sign-out notification clears a sibling tab's synthetic private surface", async ({ page, context }) => {
  const sibling = await context.newPage();
  await page.goto(`${base}?scenario=account-session`);
  await sibling.goto(`${base}?scenario=account-session`);
  await expect(sibling.getByRole("heading", { name: "Synthetic session-protected account" })).toBeVisible();
  await page.route("**/sign-out", route => route.fulfill({ contentType: "text/html", body: "<p>Synthetic sign-out request</p>" }));
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(sibling).toHaveURL(base);
  await expect(sibling.getByRole("heading", { name: "Synthetic session-protected account" })).toHaveCount(0);
  await sibling.close();
});

test("a restored cached private surface requests a server reload", async ({ page }) => {
  await page.goto(`${base}?scenario=account-session`);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await expect(page.locator("body")).toBeHidden();
  const loaded = page.waitForEvent("load");
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await loaded;
  await expect(page.locator("body")).toBeVisible();
  // This proves the reload request only; the real server must recheck the real session.
  await expect(page.getByRole("heading", { name: "Synthetic session-protected account" })).toBeVisible();
});
