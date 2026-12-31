import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
async function open(page: Page, scenario = "verification") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Checkout engineering workspace", exact: true }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Runs", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: `Inspect run ${scenario === "verification-child" ? "synthetic_verification_verified" : "synthetic_mismatch"}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Verification", exact: true })).toBeVisible();
}
async function preview(page: Page) {
  await page.getByRole("button", { name: "Request verification", exact: true }).click();
  await expect(page.getByLabel("Fixed path on the same target", { exact: true })).toBeFocused();
  await page.getByLabel("Fixed path on the same target", { exact: true }).fill("/fixed");
  await page.getByRole("button", { name: "Preview verification plan", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Exact verification plan", exact: true })).toBeFocused();
}
async function review(page: Page) {
  await preview(page);
  await page.getByRole("checkbox", { name: /I reviewed this exact fixed path/ }).check();
  await page.getByRole("button", { name: "Request independent verification approval", exact: true }).click();
}
async function confirm(page: Page) { await page.getByRole("button", { name: "Confirm verification request", exact: true }).click(); }
async function compare(page: Page, kind = "verified") { await page.getByRole("button", { name: `Compare verification synthetic_verification_${kind}`, exact: true }).click(); }
async function noWrites(page: Page) {
  await expect(page.getByLabel("Verification requests", { exact: true })).toHaveText("0");
  await expect(page.getByLabel("Forbidden verification operations", { exact: true })).toHaveText("0");
}

test("same-target request needs exact preview, unchecked attestation and confirmation before awaiting approval", async ({ page }) => {
  await open(page); await preview(page);
  await expect(page.getByRole("list", { name: "Reviewed plan actions" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Request independent verification approval", exact: true })).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: /I reviewed this exact fixed path/ })).not.toBeChecked();
  await page.getByRole("checkbox", { name: /I reviewed this exact fixed path/ }).check();
  await page.getByRole("button", { name: "Request independent verification approval", exact: true }).click();
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await expect(page.getByRole("dialog")).toContainText("awaiting-approval"); await noWrites(page);
  await confirm(page);
  await expect(page.getByLabel("Verification requests", { exact: true })).toHaveText("1");
  await expect(page.getByRole("status").filter({ hasText: "Request confirmed. Inspect" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview verification plan", exact: true })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Run plan observations" })).toContainText("Mismatch");
  await expect(page.getByLabel("Forbidden verification operations", { exact: true })).toHaveText("0");
});

test("invalid paths cannot be requested and edits invalidate preview and attestation", async ({ page }) => {
  await open(page); await page.getByRole("button", { name: "Request verification", exact: true }).click();
  for (const path of ["", "https://other.dev/", "//other.dev/", "/fixed?secret=value", "/fixed%20path"]) {
    await page.getByLabel("Fixed path on the same target", { exact: true }).fill(path);
    await page.getByRole("button", { name: "Preview verification plan", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("relative path");
    await expect(page.getByRole("checkbox", { name: /I reviewed this exact fixed path/ })).toHaveCount(0);
  }
  await page.getByLabel("Fixed path on the same target", { exact: true }).fill("/fixed");
  await page.getByRole("button", { name: "Preview verification plan", exact: true }).click();
  await page.getByRole("checkbox", { name: /I reviewed this exact fixed path/ }).check();
  await page.getByLabel("Fixed path on the same target", { exact: true }).fill("/checkout");
  await expect(page.getByRole("heading", { name: "Exact verification plan", exact: true })).toHaveCount(0);
  await noWrites(page);
});

test("comparison aligns immutable expected text and original mismatch versus all copied passing assertions", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await open(page); await compare(page);
  await expect(page.locator(".verification-comparison").getByRole("status")).toHaveText("Verified assertions");
  const attribution = page.locator(".verification-comparison .queue-context");
  await expect(attribution).toContainText("Participant 1");
  await expect(attribution).toContainText("Participant 2");
  await expect(attribution).not.toContainText(/user_/);
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.getByRole("row").nth(1)).toContainText("Action 2");
  await expect(table.getByRole("row").nth(1).locator("pre")).toHaveText("$78");
  await expect(table.getByRole("row").nth(1).getByRole("cell").nth(0)).toHaveText("Mismatch");
  await expect(table.getByRole("row").nth(1).getByRole("cell").nth(1)).toHaveText("Passed");
  await expect(page.locator(".verification-footnote")).toContainText("do not prove a fix was applied or deployed");
  await noWrites(page); expect(external).toEqual([]);
});

test("a verification run opens its original comparison without allowing a chain and shows the recorded relationship event", async ({ page }) => {
  await open(page, "verification-child");
  await expect(page.locator(".verification-section")).toContainText("new verification requests must start from the original mismatch");
  await expect(page.locator(".verification-comparison").getByRole("status")).toHaveText("Verified assertions");
  await expect(page.getByRole("button", { name: "Request verification", exact: true })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Recorded run events", exact: true })).toContainText("Verification relationship recorded");
  await expect(page.getByRole("table")).toBeVisible();
  await noWrites(page);
});

test("mismatch, pending, execution, cleanup, expiry, cancellation and invalid results never say verified", async ({ page }) => {
  for (const kind of ["mismatch", "pending", "execution_failed", "cleanup_failed", "lease_expired", "cancelled", "unavailable"]) {
    await open(page); await compare(page, kind);
    await expect(page.locator(".verification-comparison").getByRole("status")).not.toHaveText("Verified assertions");
    if (kind === "unavailable") await expect(page.getByRole("table")).toHaveCount(0);
    else if (kind !== "mismatch") await expect(page.getByRole("table")).toContainText("Not recorded");
    await noWrites(page);
  }
});

test("viewer, disabled, passed and invalid source states withhold new request controls", async ({ page }) => {
  for (const scenario of ["verification-viewer", "verification-disabled", "verification-passed-source", "verification-invalid-source"]) {
    await open(page, scenario);
    await expect(page.getByRole("button", { name: "Request verification", exact: true })).toHaveCount(0);
    if (scenario === "verification-viewer") { await compare(page); await expect(page.getByRole("table")).toBeVisible(); }
    if (scenario === "verification-invalid-source") await expect(page.getByRole("list", { name: "Related verification runs" })).toHaveCount(0);
    await noWrites(page);
  }
  await open(page, "verification-developer"); await expect(page.getByRole("button", { name: "Request verification", exact: true })).toBeEnabled();
});

test("missing, foreign, loading and empty query states stay honest without raw errors", async ({ page }) => {
  for (const scenario of ["verification-missing", "verification-foreign"]) {
    await open(page, scenario); await expect(page.getByRole("alert")).toContainText("Verification unavailable");
    await expect(page.getByRole("button", { name: "Request verification", exact: true })).toHaveCount(0);
    await expect(page.getByText("Synthetic raw provider payload", { exact: false })).toHaveCount(0);
  }
  await open(page, "verification-loading"); await expect(page.getByRole("status").filter({ hasText: "Loading verification relationships" })).toBeVisible();
  await open(page, "verification-empty"); await expect(page.getByRole("heading", { name: "No verification requests recorded", exact: true })).toBeVisible();
  await noWrites(page);
});

test("source revisions and query failure discard draft review and close obsolete confirmation", async ({ page }) => {
  for (const control of ["Change original verification context", "Fail verification query", "Load verification query"]) {
    await open(page); await review(page);
    await page.getByRole("button", { name: control, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Exact verification plan", exact: true })).toHaveCount(0);
    await noWrites(page);
  }
});

test("pending request shares evidence/run/workspace locks and cannot dismiss or submit twice", async ({ page }) => {
  await open(page, "verification-pending"); await review(page); await confirm(page);
  await expect(page.getByRole("button", { name: "Requesting verification…", exact: true })).toBeDisabled();
  for (const label of ["Back to runs", "Add evidence", "Close verification request"]) await expect(page.getByRole("button", { name: label, exact: true })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Current team", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Resolve verification request", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Verification requests", { exact: true })).toHaveText("1");
  await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeEnabled();
});

test("uncertain and stale requests hide previous context and lock without replay, while denial hides the run", async ({ page }) => {
  for (const scenario of ["verification-uncertain", "verification-stale", "verification-denied"]) {
    await open(page, scenario); await review(page); await confirm(page);
    await expect(page.getByRole("alert").filter({ hasText: scenario.endsWith("denied") ? "Your access could not be confirmed" : scenario.endsWith("stale") ? "changed after review" : "not confirmed" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Request verification", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Verification requests", { exact: true })).toHaveText("1");
    if (!scenario.endsWith("denied")) await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
    else await expect(page.getByRole("heading", { name: "Private evidence", exact: true })).toHaveCount(0);
  }
});

test("team, role, membership, run, session and connection loss discard old review and late requests", async ({ page }) => {
  for (const control of ["Demote verification role", "Remove verification memberships", "Fail verification run", "Lose verification session", "Lose verification connection"]) {
    await open(page, "verification-pending"); await review(page); await confirm(page);
    await page.getByRole("button", { name: control, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await page.getByRole("button", { name: "Resolve verification request", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Exact verification plan", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Verification requests", { exact: true })).toHaveText("1");
  }
  await open(page); await preview(page);
  await page.getByRole("combobox", { name: "Current team", exact: true }).click();
  await page.getByRole("option", { name: "Platform reliability", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Exact verification plan", exact: true })).toHaveCount(0);
});

test("selected comparison survives its bounded window, while changed source withholds its assertion data", async ({ page }) => {
  await open(page, "verification-truncated"); await compare(page);
  await page.getByRole("button", { name: "Remove verification from list window", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await page.getByRole("button", { name: "Change original verification context", exact: true }).click();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.locator(".verification-comparison").getByRole("status")).toHaveText("Comparison unavailable");
  await page.getByRole("button", { name: "Back to verification list", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Verification", exact: true })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Only the newest 20" })).toBeVisible();
  await noWrites(page);
});

test("safe confirmation focus, keyboard wrapping and Escape cancellation send no request", async ({ page }) => {
  await open(page); await review(page);
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await expect(page.getByRole("button", { name: "Confirm verification request", exact: true })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.keyboard.press("Escape"); await expect(page.getByRole("button", { name: "Request independent verification approval", exact: true })).toBeFocused();
  await noWrites(page);
});

test("both-theme request and comparison fit shipped widths with keyboard scrolling and no external requests", async ({ page }) => {
  test.setTimeout(90_000);
  const directory = ".impeccable/review/verification";
  await mkdir(directory, { recursive: true });
  const errors: string[] = [], external: string[] = [];
  const contrast: { theme: string; foreground: string; background: string; ratio: number }[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript((value) => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 }); await open(page); await compare(page);
      const region = page.getByRole("region", { name: "Original versus verification assertions", exact: true });
      await region.focus(); await expect(region).toBeFocused();
      if (width === 1440) {
        const pairs = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          const luminance = (token: string) => {
            const value = style.getPropertyValue(`--${token}`).trim().replace("#", "");
            const rgb = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255).map((number) => number <= .04045 ? number / 12.92 : ((number + .055) / 1.055) ** 2.4);
            return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
          };
          return [["ink", "surface"], ["ink-secondary", "surface"], ["success", "surface"], ["warning", "surface"], ["action-ink", "action"], ["ink", "surface-subtle"]].map(([foreground, background]) => ({ foreground, background, ratio: (Math.max(luminance(foreground), luminance(background)) + .05) / (Math.min(luminance(foreground), luminance(background)) + .05) }));
        });
        contrast.push(...pairs.map((pair) => ({ theme, ...pair })));
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width < 560) expect(await region.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
      const height = await page.locator(".verification-section").evaluate((element) => Math.ceil(element.getBoundingClientRect().height));
      await page.setViewportSize({ width, height: Math.max(1000, height + 96) });
      await page.locator(".verification-section").screenshot({ path: `${directory}/${theme}-${width}-comparison.png`, animations: "disabled" });
      await page.setViewportSize({ width, height: 1000 }); await review(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 1440 || width === 320) await page.getByRole("dialog").screenshot({ path: `${directory}/${theme}-${width}-confirmation.png`, animations: "disabled" });
      await page.keyboard.press("Escape"); await noWrites(page);
    }
  }
  expect(errors).toEqual([]); expect(external).toEqual([]);
  for (const pair of contrast) expect(pair.ratio, `${pair.theme} ${pair.foreground} on ${pair.background}`).toBeGreaterThanOrEqual(4.5);
  await writeFile(`${directory}/metrics.json`, JSON.stringify({ source: "Synthetic verification transport only, no live backend or paid execution", widths: [1440, 1024, 390, 320], contrast, errors, external }, null, 2));
});
