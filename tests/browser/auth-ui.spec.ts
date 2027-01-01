import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

test.use({ baseURL: "http://127.0.0.1:3101" });

test("provider choices are distinct native POST forms and preserve invitation context", async ({ page }) => {
  await page.goto("/sign-in?from=join");
  for (const provider of ["Google", "GitHub"]) {
    const button = page.getByRole("button", { name: `Continue with ${provider}` });
    await expect(button).toBeVisible();
    await expect(button.locator("svg")).toHaveAttribute("aria-hidden", "true");
    const form = button.locator("..");
    await expect(form).toHaveAttribute("method", "post");
    await expect(form).toHaveAttribute("action", `/auth/start?mode=sign-in&from=join&method=${provider.toLowerCase()}`);
  }
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("autocomplete", "current-password");
  await page.getByRole("link", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue with GitHub" }).locator("..")).toHaveAttribute("action", "/auth/start?mode=sign-up&from=join&method=github");
});

test("a provider handoff cannot be submitted twice and recovers on browser Back", async ({ page }) => {
  let submissions = 0;
  await page.route("**/auth/start?**", async route => {
    submissions++;
    await route.fulfill({ contentType: "text/html", body: "<h1>Synthetic provider handoff</h1>" });
  });
  await page.goto("/sign-in");
  // Keep this first native submit in the current document to inspect React's pending state.
  await page.evaluate(() => document.addEventListener("submit", event => event.preventDefault(), { once: true }));
  const button = page.getByRole("button", { name: "Continue with Google" });
  await button.click();
  await expect(page.getByRole("button", { name: "Continuing" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeDisabled();
  expect(submissions).toBe(0);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow")));
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole("heading", { name: "Synthetic provider handoff" })).toBeVisible();
  expect(submissions).toBe(1);
  await page.goBack();
  await expect(button).toBeEnabled();
});

test("sign-in and sign-up have distinct finite illustrations with reduced-motion alternatives", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/sign-in");
  const figure = page.getByRole("figure", { name: "Illustrated workspace return paths" });
  await expect(figure).toBeVisible();
  await expect(figure.getByRole("button")).toHaveCount(0);
  const running = () => figure.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length);
  expect(await figure.evaluate(element => element.getAnimations({ subtree: true }).length)).toBeGreaterThan(0);
  expect(await figure.evaluate(element => element.getAnimations({ subtree: true }).every(animation => animation.effect?.getTiming().iterations === 1))).toBe(true);
  await expect.poll(running, { timeout: 6000 }).toBe(0);
  await page.goto("/sign-up");
  const team = page.getByRole("figure", { name: "Illustrated report, approval and recorded outcomes" });
  await expect(team).toBeVisible();
  await expect(team).toContainText("A teammate approves");
  await expect(team).toContainText("Steps + expected");
  await expect(figure).toHaveCount(0);
  await expect(team.getByRole("button")).toHaveCount(0);
  expect(await team.evaluate(element => element.getAnimations({ subtree: true }).every(animation => {
    const timing = animation.effect!.getTiming();
    return timing.iterations === 1 && Number(timing.duration) + (timing.delay ?? 0) <= 5000;
  }))).toBe(true);
  await expect.poll(() => team.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length), { timeout: 6000 }).toBe(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await team.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(team).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});

test("password eye controls preserve input values, work from the keyboard and never submit", async ({ page }) => {
  let submissions = 0;
  page.on("request", request => { if (request.method() === "POST") submissions++; });
  for (const path of ["/sign-in", "/sign-up", "/sign-in?step=password"]) {
    await page.goto(path);
    const password = page.locator("#account-password");
    const toggle = page.getByRole("button", { name: "Show password", exact: true });
    await password.fill("local-only-example");
    await expect(password).toHaveAttribute("type", "password");
    await toggle.click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Hide password", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(password).toHaveValue("local-only-example");
    if (path.includes("step=password")) {
      const confirmation = page.getByLabel("Confirm new password", { exact: true });
      await confirmation.fill("local-only-example");
      await page.getByRole("button", { name: "Show password confirmation" }).click();
      await expect(confirmation).toHaveAttribute("type", "text");
      await page.getByRole("button", { name: "Hide password confirmation" }).click();
      await expect(confirmation).toHaveAttribute("type", "password");
      await expect(password).toHaveAttribute("type", "text");
    }
    await page.getByRole("button", { name: "Hide password", exact: true }).focus();
    await page.keyboard.press("Space");
    await expect(password).toHaveAttribute("type", "password");
    await expect(password).toHaveValue("local-only-example");
    await expect(toggle).toHaveAttribute("aria-controls", "account-password");
  }
  expect(submissions).toBe(0);
});

test("the story stays at viewport height while only the form column scrolls", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/sign-up");
  const story = page.getByRole("complementary");
  const original = (await story.boundingBox())!;
  expect(original.y).toBe(16);
  expect(original.height).toBe(568);
  const access = page.getByRole("region", { name: "Account access", exact: true });
  await access.getByRole("link", { name: "Sign in", exact: true }).scrollIntoViewIfNeeded();
  expect(await access.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await story.boundingBox()).toEqual(original);
  expect(await story.evaluate(element => element.scrollTop)).toBe(0);
  await page.setViewportSize({ width: 320, height: 600 });
  await access.getByRole("link", { name: "Sign in", exact: true }).scrollIntoViewIfNeeded();
  expect(await access.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(access.getByRole("link", { name: "Sign in", exact: true })).toBeInViewport();
});

test("auth stories fit the available height and mobile uses a textured form with a branded header", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const mode of ["sign-up", "sign-in"]) {
    await page.goto(`/${mode}`);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      for (const viewport of [
        { width: 1920, height: 820 }, { width: 1440, height: 768 },
        { width: 1440, height: 721 }, { width: 1440, height: 720 },
        { width: 1280, height: 600 }, { width: 1024, height: 500 },
        { width: 761, height: 481 }, { width: 1280, height: 480 },
        { width: 844, height: 390 }, { width: 320, height: 480 },
      ]) {
        await page.setViewportSize(viewport);
        const story = page.locator("aside");
        const figure = story.getByRole("figure");
        const label = `${mode}, ${theme}, ${viewport.width} by ${viewport.height}`;
        if (viewport.width <= 760 || viewport.height <= 480) {
          await expect(figure, label).toBeHidden();
          await expect(story, label).toBeHidden();
          await expect(page.getByRole("link", { name: "R's ReproRelay, home" }), label).toBeVisible();
          const brand = page.getByRole("link", { name: "R's ReproRelay, home" });
          expect(await brand.evaluate(element => getComputedStyle(element).textDecorationLine), label).toBe("none");
          expect(await brand.evaluate(element => parseFloat(getComputedStyle(element).fontSize)), label).toBeLessThanOrEqual(17);
          await expect(page.getByRole("link", { name: "Back to home" }), label).toBeHidden();
          const grain = await page.getByRole("main").evaluate(element => {
            const style = getComputedStyle(element, "::before");
            return { content: style.content, image: style.backgroundImage, pointerEvents: style.pointerEvents };
          });
          expect(grain.content, label).toBe('""');
          expect(grain.image, label).toContain("/textures/grain.svg");
          expect(grain.pointerEvents, label).toBe("none");
        } else {
          await expect(figure, label).toBeVisible();
          const bounds = (await story.boundingBox())!;
          const creator = story.getByRole("link", { name: "Rohan Sharma" });
          await expect(creator, label).toHaveAttribute("href", "https://rohansrma.me");
          for (const element of [story.locator(".app-mark"), figure.locator("svg").first(), creator]) {
            const item = (await element.boundingBox())!;
            expect(item.height, label).toBeGreaterThan(0);
            expect(item.y, label).toBeGreaterThanOrEqual(bounds.y);
            expect(item.y + item.height, label).toBeLessThan(bounds.y + bounds.height);
          }
          if (viewport.width >= 1280 && viewport.height >= 600) {
            const artwork = (await figure.locator("svg").first().boundingBox())!;
            expect(artwork.height, label).toBeGreaterThanOrEqual(artwork.width * 340 / 480 * .9);
          }
          expect(await story.evaluate(element => element.scrollHeight - element.clientHeight), label).toBeLessThanOrEqual(1);
        }
        expect(await page.evaluate(() => document.documentElement.scrollHeight), label).toBeLessThanOrEqual(viewport.height);
        await expect(figure.locator("figcaption"), label).toHaveCount(0);
        const access = page.getByRole("region", { name: "Account access", exact: true });
        await access.getByRole("link", { name: mode === "sign-up" ? "Sign in" : "Create account", exact: true }).scrollIntoViewIfNeeded();
        await expect(access.getByRole("link", { name: mode === "sign-up" ? "Sign in" : "Create account", exact: true }), label).toBeInViewport();
        expect(await story.evaluate(element => element.scrollTop), label).toBe(0);
        expect(await page.evaluate(() => window.scrollY), label).toBe(0);
      }
    }
  }
});

test("recovery forms offer resend and a new password without exposing reset tokens", async ({ page }) => {
  await page.goto("/sign-in?step=verify&error=wait&from=join");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Wait a minute");
  await expect(page.getByRole("button", { name: "Resend code" }).locator("..")).toHaveAttribute("action", "/auth/start?mode=sign-in&from=join&method=resend");
  await expect(page.getByLabel("Verification code")).toHaveAttribute("autocomplete", "one-time-code");
  await page.goto("/sign-in?step=password");
  await expect(page.getByLabel("New password", { exact: true })).toHaveAttribute("autocomplete", "new-password");
  await expect(page.getByLabel("Confirm new password")).toBeVisible();
  await expect(page.locator('input[name="token"]')).toHaveCount(0);
  await page.goto("/sign-in?reset=complete");
  await expect(page.getByRole("status")).toContainText("Sign in with your new password");
});

test("a rejected sign-in keeps the complete form and story in a normal desktop viewport", async ({ page }) => {
  await mkdir("artifacts/auth-error-review", { recursive: true });
  await page.route("**/auth/start?**", route => route.fulfill({ status: 303, headers: { location: "/sign-in?error=credentials" } }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1536, height: 721 });
  await page.goto("/sign-in");
  await page.getByLabel("Email address", { exact: true }).fill("synthetic@example.test");
  await page.getByLabel("Password", { exact: true }).fill("local-only-example");
  await page.getByRole("button", { name: "Sign in with email", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in\?error=credentials$/);
  const access = page.getByRole("region", { name: "Account access", exact: true });
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    for (const element of [
      access.getByRole("heading", { name: "Sign in", exact: true }),
      access.getByRole("alert"),
      access.getByLabel("Email address", { exact: true }),
      access.getByLabel("Password", { exact: true }),
      access.getByRole("button", { name: "Sign in with email", exact: true }),
      access.getByRole("link", { name: "Forgot password?", exact: true }),
      access.getByRole("link", { name: "Create account", exact: true }),
      page.getByRole("complementary").getByRole("link", { name: "Rohan Sharma", exact: true }),
    ]) await expect(element, theme).toBeInViewport({ ratio: 1 });
    expect(await access.evaluate(element => element.scrollHeight - element.clientHeight), theme).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollHeight), theme).toBe(721);
    expect(await page.evaluate(() => window.scrollY), theme).toBe(0);
    await page.screenshot({ path: `artifacts/auth-error-review/sign-in-error-${theme}-1536.png`, fullPage: true });
  }
});

test("sign-in and create-account titles and controls share the same type scale", async ({ page }) => {
  for (const viewport of [{ width: 1536, height: 721 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(viewport);
    let signInTypography;
    for (const mode of ["sign-in", "sign-up"]) {
      await page.goto(`/${mode}?error=credentials`);
      await page.evaluate(() => document.fonts.ready);
      const typography = [];
      for (const element of [
        page.getByRole("heading", { level: 1 }),
        page.locator('label[for="account-email"]'),
        page.getByLabel("Email address", { exact: true }),
        page.getByRole("button", { name: mode === "sign-in" ? "Sign in with email" : "Sign up with email", exact: true }),
      ]) typography.push(await element.evaluate(item => {
        const style = getComputedStyle(item);
        return { size: style.fontSize, weight: style.fontWeight, lineHeight: style.lineHeight, family: style.fontFamily, spacing: style.letterSpacing };
      }));
      expect(typography[0]).toMatchObject({ size: "32px", weight: "600", lineHeight: "38.4px", spacing: "-0.8px" });
      if (mode === "sign-in") signInTypography = typography;
      else expect(typography).toEqual(signInTypography);
    }
  }
});

test("auth errors keep recovery controls reachable and the illustration contained at small sizes", async ({ page }) => {
  test.setTimeout(90_000);
  await mkdir("artifacts/auth-error-review", { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const cases = [
    { path: "/sign-in?error=credentials", action: "Sign in with email", alternate: "Create account" },
    { path: "/sign-up?error=credentials", action: "Sign up with email", alternate: "Sign in" },
    { path: "/sign-in?step=verify&error=code", action: "Verify code", alternate: "Create account" },
    { path: "/sign-in?step=password&error=confirmation", action: "Reset password", alternate: "Create account" },
  ];
  for (const entry of cases) {
    await page.goto(entry.path);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      for (const viewport of [
        { width: 1920, height: 900 }, { width: 1440, height: 721 },
        { width: 1280, height: 600 }, { width: 1024, height: 500 },
        { width: 761, height: 481 }, { width: 390, height: 844 },
        { width: 320, height: 568 }, { width: 960, height: 450 },
      ]) {
        await page.setViewportSize(viewport);
        const label = `${entry.path}, ${theme}, ${viewport.width} by ${viewport.height}`;
        const access = page.getByRole("region", { name: "Account access", exact: true });
        const story = page.locator("aside");
        const originalStory = await story.boundingBox();
        for (const control of [
          access.getByRole("alert"),
          ...await access.locator('input:not([type="hidden"])').all(),
          ...await access.getByRole("button", { name: /^(Show password|Show password confirmation|Resend code)$/ }).all(),
          access.getByRole("button", { name: entry.action, exact: true }),
          access.getByRole("link", { name: entry.alternate, exact: true }),
        ]) {
          await control.scrollIntoViewIfNeeded();
          await expect(control, label).toBeInViewport({ ratio: 1 });
        }
        if (viewport.width > 760 && viewport.height > 480) {
          const bounds = originalStory!;
          for (const content of [story.getByRole("figure"), story.getByRole("link", { name: "Rohan Sharma", exact: true })]) {
            const item = (await content.boundingBox())!;
            expect(item.y, label).toBeGreaterThanOrEqual(bounds.y);
            expect(item.y + item.height, label).toBeLessThanOrEqual(bounds.y + bounds.height);
          }
          expect(await story.boundingBox(), label).toEqual(originalStory);
          expect(await story.evaluate(element => element.scrollTop), label).toBe(0);
        } else await expect(story, label).toBeHidden();
        expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBeLessThanOrEqual(viewport.width);
        expect(await page.evaluate(() => document.documentElement.scrollHeight), label).toBeLessThanOrEqual(viewport.height);
        expect(await page.evaluate(() => window.scrollY), label).toBe(0);
        if (entry.path === "/sign-in?error=credentials" && viewport.width === 390) await page.screenshot({ path: `artifacts/auth-error-review/sign-in-error-${theme}-390.png`, fullPage: true });
      }
    }
  }
});

test("auth layouts fit desktop and narrow screens in both themes", async ({ page }) => {
  await mkdir("artifacts/auth-review", { recursive: true });
  const errors: string[] = [];
  const external: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => { if (new URL(request.url()).origin !== "http://127.0.0.1:3101") external.push(new URL(request.url()).origin); });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    for (const mode of ["sign-in", "sign-up"]) {
      await page.goto(`/${mode}`);
      // Theme is shared across the application and must remain usable on every entry page.
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      for (const width of [1440, 1024, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
        await expect(page.getByRole("button", { name: mode === "sign-in" ? "Sign in with email" : "Sign up with email" })).toBeVisible();
        if (width === 1440 || width === 390) await page.screenshot({ path: `artifacts/auth-review/${mode}-${theme}-${width}.png`, fullPage: true });
      }
    }
  }
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
