import { test, expect } from "@playwright/test";

test.use({ baseURL: "http://127.0.0.1:" + (process.env.REPRORELAY_APP_FIXTURE_PORT || 3101) });

test("a native sign-out form sends its real origin and clears the local route guard", async ({ page }) => {
  await page.goto("/sign-in");
  const origin = new URL(page.url()).origin;
  const configured = await page.locator("#account-email").count() > 0;
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const posted = page.waitForResponse(response => response.url() === `${origin}/sign-out` && response.request().method() === "POST");
  await page.evaluate(() => {
    const form = document.createElement("form");
    form.action = "/sign-out";
    form.method = "post";
    document.body.append(form);
    form.requestSubmit();
  });
  const response = await posted;
  expect(response.request().headers().origin).toBe(origin);
  expect(response.status()).toBe(configured ? 303 : 503);
});

test("account layout keeps keyboard, theme and invitation context on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/sign-in?from=join&error=email");
  await expect(page.getByText("After authentication, reopen your invitation or paste the code to review your role.")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "R's ReproRelay, back to invitation" })).toBeFocused();
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await page.setViewportSize({ width: 320, height: 720 });
  if (await page.locator("#account-email").count()) {
    await expect(page.getByLabel("Email address")).toHaveAttribute("aria-invalid", "true");
    await page.getByRole("button", { name: "Sign in with email" }).click();
    await expect(page.getByLabel("Email address")).toBeFocused();
  }
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page).toHaveURL(/sign-up\?from=join$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("link", { name: "R's ReproRelay, back to invitation" })).toHaveAttribute("href", "/join");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("account settings require authentication and GET sign-out is harmless", async ({ request }) => {
  const account = await request.get("/account", { maxRedirects: 0 });
  expect([302, 303, 307, 401, 503]).toContain(account.status());
  const response = await request.get("/sign-out", { maxRedirects: 0 });
  expect(response.status()).toBe(303);
  expect(response.headers().location).toBe("/sign-in");
});

test("the private session probe returns a non-redirecting anonymous denial", async ({ request }) => {
  const response = await request.get("/account/session", { maxRedirects: 0 });
  expect([401, 503]).toContain(response.status());
  expect(response.headers().location).toBeUndefined();
  if (response.status() === 401) {
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.text()).toBe("");
  }
});

test("private doodle endpoints deny anonymous requests without redirects or caching", async ({ request }) => {
  for (const method of ["GET", "POST"] as const) {
    const response = await request.fetch("/account/avatar", { method, maxRedirects: 0 });
    expect([401, 403, 503]).toContain(response.status());
    expect(response.headers().location).toBeUndefined();
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers().vary).toContain("Cookie");
    expect(await response.json()).toEqual({ error: "Your picture could not be confirmed. Reload to check your account." });
  }
});

test("account pages wait for a choice and keep join navigation local", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Sign up" }).first().click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByRole("heading", {name: "Create your account"})).toBeVisible();
  const alert = page.getByRole("main").getByRole("alert");
  if (await alert.count()) {
    await expect(alert).toContainText("Account access is unavailable");
  } else {
    await expect(page.getByLabel("Email address")).toHaveAttribute("type", "email");
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("autocomplete", "new-password");
    await expect(page.getByLabel("Full name")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
  }
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  if (await page.locator("#account-email").count()) {
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("autocomplete", "current-password");
    await page.getByRole("link", { name: "Use an email code" }).click();
    await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();
    await page.getByRole("link", { name: "Back to sign-in" }).click();
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible();
  }
  await page.getByRole("link", { name: "Back to home" }).click();
  await page.getByRole("link", { name: "Join a team" }).first().click();
  await expect(page).toHaveURL(/\/join$/);
  await page.getByRole("link", { name: "Back to home" }).click();
  await expect(page).toHaveURL("/");
});

test("public homepage explains the workflow without running it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("repeatable browser test");
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/sign-in");
  await expect(page.getByRole("link", { name: "Join a team" }).first()).toHaveAttribute("href", "/join");
  await expect(page.getByRole("link", { name: "Open workspace" })).toHaveCount(0);
  await expect(page.locator("header").getByRole("link", { name: "R's ReproRelay" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(6);
  const stages = page.getByRole("group", { name: "Example workflow stages" });
  await stages.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.locator("#flow")).toContainText("who did not request the run");
  await page.setViewportSize({ width: 360, height: 800 });
  await stages.getByRole("button", { name: "Replay", exact: true }).click();
  await expect(page.locator("#flow")).toContainText("Saving or approving a plan does not start a browser");
  await stages.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.locator("#flow").getByRole("figure")).toContainText("Matched");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("background animation follows the pause control and site theme", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light" });
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const evidence = page.locator("#evidence");
  await evidence.scrollIntoViewIfNeeded();
  const active = () => evidence.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length);
  await expect.poll(active).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pause background animation", exact: true }).click();
  await evidence.scrollIntoViewIfNeeded();
  await expect.poll(active).toBe(0);
});
test("serves a real health endpoint", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(health.headers()["x-content-type-options"]).toBe("nosniff");
  expect(await health.json()).toMatchObject({ status: "ok" });
});

test("never returns workspace data to an anonymous request", async ({ request }) => {
  const response = await request.get("/api/workspace", { maxRedirects: 0 });
  // Next loads .env files itself: setup can legitimately change between runs.
  // Missing configuration must fail closed; configured auth may redirect to WorkOS.
  expect([302, 303, 307, 401, 503]).toContain(response.status());
  if (response.status() === 503) expect(await response.json()).toEqual({ error: "Authentication setup required" });
});
