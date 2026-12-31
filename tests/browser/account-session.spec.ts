import { expect, test } from "@playwright/test";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("an expired session clears mounted private content and stops background checks", async ({ page }) => {
  await page.clock.install();
  let valid = true;
  let checks = 0;
  await page.route("**/account/session", route => {
    checks++;
    return valid ? route.fulfill({ json: { sessionId: "synthetic_session_001" } }) : route.fulfill({ status: 401 });
  });
  await page.goto(`${base}?scenario=account-session-guard`);
  await expect(page.getByRole("heading", { name: "Synthetic private account details" })).toBeVisible();
  await expect.poll(() => checks).toBe(1);
  valid = false;
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("alert")).toContainText("Your session ended");
  await expect(page.getByText("Private fixture content")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/sign-in?error=expired");
  const stoppedAt = checks;
  await page.clock.fastForward(180_000);
  expect(checks).toBe(stoppedAt);
});

test("a changed signed-in identity clears previous-account content", async ({ page }) => {
  await page.route("**/account/session", route => route.fulfill({ json: { sessionId: "synthetic_other_session" } }));
  await page.goto(`${base}?scenario=account-session-guard`);
  await expect(page.getByRole("alert")).toContainText("account changed");
  await expect(page.getByText("Private fixture content")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reload page" })).toBeVisible();
  await page.screenshot({ path: "artifacts/phase1-review/session-changed.png" });
});

test("a connection failure hides private content without calling it a logout or retrying automatically", async ({ page }) => {
  await page.clock.install();
  let checks = 0;
  await page.route("**/account/session", route => { checks++; return route.abort("failed"); });
  await page.goto(`${base}?scenario=account-session-guard`);
  await expect(page.getByRole("alert")).toContainText("Your session could not be checked");
  await expect(page.getByText("Private fixture content")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign in again" })).toHaveCount(0);
  await page.clock.fastForward(180_000);
  expect(checks).toBe(1);
});

test("session checks are bounded, deduplicated on focus and skipped in hidden tabs", async ({ page }) => {
  await page.clock.install();
  let checks = 0;
  await page.route("**/account/session", route => { checks++; return route.fulfill({ json: { sessionId: "synthetic_session_001" } }); });
  await page.goto(`${base}?scenario=account-session-guard`);
  await expect.poll(() => checks).toBe(1);
  await page.evaluate(() => { for (let index = 0; index < 10; index++) window.dispatchEvent(new Event("focus")); });
  expect(checks).toBe(1);
  await page.evaluate(() => Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }));
  await page.clock.fastForward(60_000);
  expect(checks).toBe(1);
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(() => checks).toBe(2);
});

test("a stalled check times out and removes private content", async ({ page }) => {
  await page.clock.install();
  await page.route("**/account/session", () => {});
  await page.goto(`${base}?scenario=account-session-guard`);
  await expect(page.getByText("Private fixture content")).toBeVisible();
  await page.clock.fastForward(8_001);
  await expect(page.getByRole("alert")).toContainText("Your session could not be checked");
  await expect(page.getByText("Private fixture content")).toHaveCount(0);
});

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
