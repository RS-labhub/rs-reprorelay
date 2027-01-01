import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const open = async (page: import("@playwright/test").Page, scenario = "notifications-ready") => {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
};

test("private notifications show distinct issues and open the exact run without marking read", async ({ page }) => {
  await open(page);
  const inbox = page.getByRole("region", { name: "Your notifications", exact: true });
  await expect(inbox.getByText("3 unread in latest 50", { exact: true })).toBeVisible();
  await expect(inbox.getByRole("listitem")).toHaveCount(4);
  for (const kind of ["Assertion mismatch", "Execution failed", "Cleanup failed", "Lease expired (recorded)"]) await expect(inbox.getByText(kind, { exact: true })).toBeVisible();
  await expect(inbox.getByRole("link", { name: "Inspect run for Synthetic panel issue 2" })).toHaveAttribute("href", "/app?team=synthetic_notification_team&tab=runs&run=synthetic_issue_run_1");
  await inbox.getByRole("link", { name: "Inspect run for Synthetic panel issue 2" }).click();
  await expect(page).toHaveURL(/tab=runs&run=synthetic_issue_run_1/);
  await expect(page.getByText("Exact synthetic run: synthetic_issue_run_1", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
  await expect(inbox.getByText("3 unread in latest 50", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("0");
});

test("viewers can explicitly mark their own items read and unread", async ({ page }) => {
  await open(page, "notifications-viewer");
  const inbox = page.getByRole("region", { name: "Your notifications", exact: true });
  await inbox.getByRole("button", { name: "Mark Synthetic panel issue 1 read", exact: true }).click();
  await expect(inbox.getByText("Marked read.", { exact: true })).toBeVisible();
  await expect(inbox.getByText("2 unread in latest 50", { exact: true })).toBeVisible();
  await inbox.getByRole("button", { name: "Mark Synthetic panel issue 1 unread", exact: true }).click();
  await expect(inbox.getByText("Marked unread.", { exact: true })).toBeVisible();
  await expect(inbox.getByText("3 unread in latest 50", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("2");
  await expect(page.getByLabel("Last notification write")).toHaveText("notifications:setRead");
});

for (const [scenario, message] of [["notifications-empty", "No issue notifications yet."], ["notifications-empty-partial", "Older notifications are outside this window"], ["notifications-empty-omitted", "Some entries are unavailable"], ["notifications-loading", "Loading your notifications"], ["notifications-error", "Notifications could not be loaded"], ["notifications-foreign", "Notifications are hidden"]]) {
  test(`notification state ${scenario} gives honest context`, async ({ page }) => {
    await open(page, scenario);
    const inbox = page.getByRole("region", { name: "Your notifications", exact: true });
    await expect(inbox.getByText(message, { exact: false })).toBeVisible();
    await expect(inbox.getByRole("listitem")).toHaveCount(0);
    await expect(page.getByText(/raw provider|secret provider/)).toHaveCount(0);
    if (scenario.includes("loading") || scenario.includes("error") || scenario.includes("foreign")) await expect(inbox.getByText("0 unread in latest 50", { exact: true })).toHaveCount(0);
  });
}

for (const action of ["Remove membership", "Lose connection", "End session", "Fail notification query"]) {
  test(`${action} hides cached issue content`, async ({ page }) => {
    await open(page);
    await expect(page.getByRole("heading", { name: "Synthetic panel issue 1", exact: true })).toBeVisible();
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("heading", { name: "Synthetic panel issue 1", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Inspect run for Synthetic panel issue 1", exact: true })).toHaveCount(0);
    await expect(page.getByText("3 unread in latest 50", { exact: true })).toHaveCount(0);
  });
}

for (const action of ["Become viewer", "Change account"]) {
  test(`${action} discards open notification context`, async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("button", { name: "Notifications", exact: true })).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("heading", { name: "Synthetic panel issue 1", exact: true })).toBeHidden();
  });
}

test("switching teams clears the prior inbox and its expanded state", async ({ page }) => {
  await open(page);
  await page.getByRole("combobox", { name: "Current team" }).click();
  await page.getByRole("option").filter({ hasText: "Synthetic other team" }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
  await expect(page.getByRole("listitem")).toHaveCount(0);
});

test("missing notification functions identify setup without inventing an access or connection failure", async ({ page }) => {
  await open(page, "notifications-missing");
  const inbox = page.getByRole("region", { name: "Your notifications", exact: true });
  await expect(inbox.getByRole("status").first()).toHaveText("Notification setup required");
  await expect(inbox.getByRole("alert")).toHaveText("Notifications are not set up yet. Ask your workspace operator to finish setup. Reloading will not complete setup.");
  await expect(inbox.getByRole("listitem")).toHaveCount(0);
  await expect(inbox.getByText("0 unread in latest 50", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Synthetic private notification diagnostic|Could not find public function/)).toHaveCount(0);
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("0");
});

for (const scenario of ["notifications-read-denied", "notifications-read-unauthenticated"]) {
  test(`${scenario} retains access recovery without suggesting setup`, async ({ page }) => {
    await open(page, scenario);
    const inbox = page.getByRole("region", { name: "Your notifications", exact: true });
    await expect(inbox.getByRole("alert")).toContainText("your access could not be confirmed");
    await expect(inbox.getByRole("alert")).toContainText("check your membership");
    await expect(inbox.getByText("Notification setup required", { exact: true })).toHaveCount(0);
    await expect(inbox.getByRole("listitem")).toHaveCount(0);
  });
}

test("a missing function hides previous notifications and a recovered read restores only current items", async ({ page }) => {
  await open(page);
  const inbox = page.getByRole("region", { name: "Your notifications", exact: true });
  await expect(inbox.getByRole("listitem")).toHaveCount(4);
  await page.getByRole("button", { name: "Simulate missing notification function" }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(inbox.getByRole("alert")).toContainText("not set up yet");
  await expect(inbox.getByRole("listitem")).toHaveCount(0);
  await expect(inbox.getByRole("link", { name: /Inspect run for/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore notification reads" }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(inbox.getByRole("alert")).toHaveCount(0);
  await expect(inbox.getByRole("listitem")).toHaveCount(4);
  await expect(inbox.getByText("3 unread in latest 50", { exact: true })).toBeVisible();
});

test("mobile notifications are narrower than desktop and remain aligned inside the viewport", async ({ page }) => {
  await mkdir("artifacts/notification-setup-review", { recursive: true });
  let desktopWidth = 0;
  for (const width of [1440, 767, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}?scenario=notifications-missing`);
    await page.addStyleTag({ content: ".fixture-controls { display: none; }" });
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const bounds = (await page.locator(".notification-content").boundingBox())!;
      if (width === 1440) { desktopWidth = bounds.width; expect(desktopWidth).toBe(440); }
      else {
        expect(bounds.width).toBeLessThan(desktopWidth);
        expect(bounds.width).toBeLessThanOrEqual(320);
        expect(bounds.x).toBeGreaterThanOrEqual(24);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 24);
      }
      await expect(page.locator(".notification-content").getByRole("alert")).toContainText("not set up yet");
      await page.screenshot({ path: `artifacts/notification-setup-review/${theme}-${width}.png`, fullPage: true, animations: "disabled" });
    }
  }
});

test("pending saves lock navigation, cannot submit twice and discard late success after access loss", async ({ page }) => {
  await open(page, "notifications-pending");
  const mark = page.getByRole("button", { name: "Mark Synthetic panel issue 1 read", exact: true });
  await mark.dblclick({ delay: 5 });
  await expect(mark).toBeDisabled();
  await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Inspect run for Synthetic panel issue 1", exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Marked read.", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("1");
  await page.getByRole("button", { name: "Remove membership", exact: true }).click();
  await page.getByRole("button", { name: "Resolve notification save", exact: true }).click();
  await expect(page.getByText("Marked read.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Your notifications", exact: true })).toHaveCount(0);
});

for (const kind of ["denied", "uncertain"]) {
  test(`${kind} saves stay sanitized and never replay`, async ({ page }) => {
    await open(page, `notifications-${kind}`);
    await page.getByRole("button", { name: "Mark Synthetic panel issue 1 read", exact: true }).click();
    await expect(page.getByRole("region", { name: "Your notifications", exact: true }).getByRole("alert").first()).toBeVisible();
    await expect(page.getByText(/Synthetic secret|raw provider/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Inspect write count" }).click();
    await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("1");
    if (kind === "denied") await expect(page.getByRole("heading", { name: "Synthetic panel issue 1", exact: true })).toHaveCount(0);
    else {
      await page.getByRole("button", { name: "Notifications", exact: true }).click();
      await expect(page.getByRole("button", { name: "Mark Synthetic panel issue 1 read", exact: true })).toBeDisabled();
    }
  });
}

test("both themes preserve keyboard access, literal text, contrast and narrow layouts", async ({ page }) => {
  await mkdir("artifacts/notification-review", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.goto(`${base}?scenario=notifications-long`);
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const toggle = page.getByRole("button", { name: "Notifications", exact: true });
      await toggle.focus(); await page.keyboard.press("Enter");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const inbox = page.getByRole("region", { name: "Your notifications", exact: true });
      await expect(inbox.getByRole("heading", { level: 3 }).first()).toContainText("<script>literal text</script>");
      await expect(inbox.locator("script")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const mark = inbox.getByRole("button", { name: "Mark Synthetic panel issue 2 read", exact: true });
      await mark.focus(); await expect(mark).toBeFocused();
      const metrics = await inbox.locator(".supporting").first().evaluate(element => {
        const rgb = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
        const foreground = rgb(getComputedStyle(element).color);
        const background = rgb(getComputedStyle(document.querySelector(".notification-content")!).backgroundColor);
        return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      });
      expect(metrics).toBeGreaterThanOrEqual(4.5);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `artifacts/notification-review/${theme}-${width}.png`, fullPage: true, animations: "disabled" });
    }
  }
  expect(errors).toEqual([]);
});
