import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const baseURL = "http://127.0.0.1:" + (process.env.REPRORELAY_APP_FIXTURE_PORT || 3101);
test.use({ baseURL });

test("the product story advances only by explicit visitor choice and never executes a browser", async ({ page }) => {
  const mutations: string[] = [];
  page.on("request", request => { if (request.method() !== "GET") mutations.push(request.method() + " " + new URL(request.url()).pathname); });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("repeatable browser test");
  await expect(page.getByRole("article")).toHaveCount(6);
  const stages = page.getByRole("group", { name: "Example workflow stages" });
  await expect(stages.getByRole("button")).toHaveCount(6);
  await expect(stages.getByRole("button", { name: "Report", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.clock.install();
  await page.clock.fastForward(25_000);
  await expect(stages.getByRole("button", { name: "Report", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const name of ["Plan", "Approve", "Replay", "Review", "Verify"]) {
    await stages.getByRole("button", { name, exact: true }).click();
    await expect(stages.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
  }
  const flow = page.locator("#flow");
  await expect(flow).toContainText("own independent approval");
  await expect(flow.getByRole("figure")).toContainText("Original run");
  await expect(flow.getByRole("figure")).toContainText("New run");
  await expect(flow.getByRole("figure")).toContainText("actual page text is not recorded");
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(stages.getByRole("button", { name: "Review", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Compare a verification run", exact: true }).click();
  await expect(stages.getByRole("button", { name: "Verify", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(mutations).toEqual([]);
});

test("ASCII remains decorative background, pause works and reduced motion is static", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const backgrounds = page.locator('[aria-hidden="true"]').filter({ has: page.locator("svg text") });
  await expect(backgrounds).toHaveCount(8);
  for (const background of await backgrounds.all()) await expect(background).toHaveCSS("pointer-events", "none");
  const running = () => backgrounds.first().evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length);
  await expect.poll(running).toBe(2);
  await page.getByRole("button", { name: "Pause background animation", exact: true }).click();
  await expect.poll(running).toBe(0);
  await page.getByRole("button", { name: "Play background animation", exact: true }).click();
  await expect.poll(running).toBe(2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(running).toBe(0);
  await expect(page.locator("main")).not.toContainText(/checkout|\$58|\$78/i);
});

test("landing and auth retain the same type, themes and controls at shipped widths", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await mkdir("artifacts/landing-review", { recursive: true });
  const metrics: unknown[] = [];
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme as "light" | "dark", reducedMotion: "reduce" });
      await page.goto("/");
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      await page.evaluate(() => document.fonts.ready);
      const heading = page.getByRole("heading", { level: 1 });
      await expect(heading).toHaveCSS("font-size", width > 760 ? "42px" : "32px");
      await expect(heading).toHaveCSS("font-weight", "600");
      await expect(heading).toHaveCSS("font-family", /Hanken Grotesk/);
      await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/sign-in");
      await expect(page.getByRole("link", { name: "Sign up", exact: true })).toHaveAttribute("href", "/sign-up");
      await expect(page.getByRole("link", { name: "Join a team", exact: true }).first()).toHaveAttribute("href", "/join");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const stageGroup = page.getByRole("group", { name: "Example workflow stages" });
      for (const stage of ["Approve", "Review", "Verify", "Report"]) {
        await stageGroup.getByRole("button", { name: stage, exact: true }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: "artifacts/landing-review/" + width + "-" + theme + ".png", fullPage: true });
      metrics.push({ width, theme, h1: await heading.evaluate(element => ({ size: getComputedStyle(element).fontSize, font: getComputedStyle(element).fontFamily })) });
    }
  }
  await page.getByRole("group", { name: "Example workflow stages" }).getByRole("button", { name: "Approve", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Example workflow stages" }).getByRole("button", { name: "Approve", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("font-family", /Hanken Grotesk/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("font-size", "32px");
  expect(errors).toEqual([]);
  await writeFile("artifacts/landing-review/metrics.json", JSON.stringify(metrics, null, 2));
});
