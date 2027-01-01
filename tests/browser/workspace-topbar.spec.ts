import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const open = async (page: import("@playwright/test").Page, scenario = "notifications-ready") => {
  await page.goto(`${base}?scenario=${scenario}`);
  return page.getByRole("combobox", { name: "Search workspace", exact: true });
};
const results = (page: import("@playwright/test").Page) => page.getByLabel("Workspace search results", { exact: true });

test("the compact bell lives in the topbar and opening it leaves the overview in place", async ({ page }) => {
  await open(page);
  const toolbar = page.getByRole("banner", { name: "Workspace toolbar" });
  const bell = toolbar.getByRole("button", { name: "Notifications", exact: true });
  await expect(bell).toBeVisible();
  await expect(bell.locator(".notification-badge")).toHaveText("3");
  await expect(page.locator(".workspace-main .notifications")).toHaveCount(0);
  const before = await page.getByRole("heading", { name: "Synthetic panel team", exact: true }).boundingBox();
  await bell.click();
  await expect(page.getByRole("heading", { name: "Your issue notifications" })).toBeVisible();
  expect(await page.getByRole("heading", { name: "Synthetic panel team", exact: true }).boundingBox()).toEqual(before);
  const bounds = await bell.boundingBox();
  expect(bounds!.width).toBe(44);
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
});

test("notification popovers dismiss with Escape, outside click and the close control without writes", async ({ page }) => {
  await open(page);
  const bell = page.getByRole("button", { name: "Notifications", exact: true });
  await bell.focus(); await page.keyboard.press("Enter");
  await expect(bell).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(bell).toHaveAttribute("aria-expanded", "false");
  await expect(bell).toBeFocused();
  await bell.click(); await page.getByRole("heading", { name: "Synthetic panel team", exact: true }).click();
  await expect(bell).toHaveAttribute("aria-expanded", "false");
  await bell.click(); await page.getByRole("button", { name: "Close notifications" }).click();
  await expect(bell).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("0");
});

test("search loads records only after two characters and opens the exact report", async ({ page }) => {
  const search = await open(page);
  await search.fill("p");
  await expect(results(page).getByText(/Type at least 2 characters/)).toBeVisible();
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Search query count")).toHaveText("0");
  await search.fill("panel");
  await expect(results(page).getByRole("group", { name: "Matching reports" }).getByRole("button")).toHaveCount(5);
  await expect(results(page).getByText(/newest 100 reports and up to 50 runs per status/)).toBeVisible();
  await results(page).getByRole("button", { name: "Synthetic panel report 2 Open report", exact: true }).click();
  await expect(page).toHaveURL(/tab=reports&report=synthetic_search_report_1/);
  await expect(page.getByText("Exact synthetic report: synthetic_search_report_1", { exact: true })).toBeVisible();
  await expect(search).toHaveValue("");
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Search query count")).toHaveText("7");
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("0");
});

test("run search matches status and opens an exact recent run", async ({ page }) => {
  const search = await open(page);
  await search.fill("running");
  await results(page).getByRole("button", { name: "Synthetic panel run running Running · Synthetic navigation app", exact: true }).click();
  await expect(page).toHaveURL(/tab=runs&run=synthetic_search_run_running/);
  await expect(page.getByText("Exact synthetic run: synthetic_search_run_running", { exact: true })).toBeVisible();
  await expect(page.locator(".topbar-page")).toHaveText("Runs");
});

test("page search works by keyboard and focuses the destination heading", async ({ page }) => {
  const search = await open(page);
  await search.fill("approved targets");
  await search.press("ArrowDown");
  await expect(results(page).getByRole("button", { name: "Approved targets", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Approved targets", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/tab=targets/);
});

test("search and notifications are mutually exclusive and search dismissal clears its query", async ({ page }) => {
  const search = await open(page);
  await search.fill("panel");
  await expect(results(page).getByRole("group", { name: "Matching reports" })).toBeVisible();
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
  await expect(results(page)).toBeHidden();
  await expect(search).toHaveValue("");
  await search.fill("targets");
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toHaveAttribute("aria-expanded", "false");
  await search.press("ArrowDown"); await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(results(page)).toBeHidden();
  await search.click(); await page.getByRole("button", { name: "Close search" }).click();
  await expect(search).toBeFocused();
  await expect(results(page)).toBeHidden();
});

for (const scenario of ["notifications-search-error", "notifications-search-foreign-report", "notifications-search-foreign-run", "notifications-search-wrong-status"]) {
  test(`${scenario} withholds records and sanitizes errors`, async ({ page }) => {
    const search = await open(page, scenario);
    await search.fill("panel");
    await expect(results(page).getByRole("alert")).toContainText("Team search is unavailable");
    await expect(results(page).getByRole("group", { name: /Matching/ })).toHaveCount(0);
    await expect(page.getByText(/secret search provider/)).toHaveCount(0);
  });
}

for (const [scenario, message] of [["notifications-search-loading", "Loading recent team records"], ["notifications-search-empty", "No matching recent team records"]]) {
  test(`${scenario} describes its state`, async ({ page }) => {
    const search = await open(page, scenario);
    await search.fill("panel");
    await expect(results(page).getByRole("status")).toContainText(message);
    await expect(results(page).getByRole("group", { name: /Matching/ })).toHaveCount(0);
  });
}

test("a search query failure removes already displayed record results", async ({ page }) => {
  const search = await open(page);
  await search.fill("panel");
  await expect(results(page).getByRole("group", { name: "Matching reports" })).toBeVisible();
  // Keep the popover open while the synthetic reactive query is invalidated.
  await page.getByRole("button", { name: "Fail search query", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(results(page).getByRole("alert")).toBeVisible();
  await expect(results(page).getByRole("group", { name: /Matching/ })).toHaveCount(0);
});

for (const action of ["Remove membership", "Lose connection", "End session", "Become viewer", "Change account"]) {
  test(`${action} disposes search results and the query`, async ({ page }) => {
    const search = await open(page);
    await search.fill("panel");
    await expect(results(page).getByRole("group", { name: "Matching reports" })).toBeVisible();
    await page.getByRole("button", { name: action, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await expect(page.getByRole("group", { name: "Matching reports" })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Search workspace" })).toHaveValue("");
    if (action === "Lose connection" || action === "End session") await expect(page.getByRole("combobox", { name: "Search workspace" })).toBeDisabled();
  });
}

test("team switching clears search and cannot expose the prior team's records", async ({ page }) => {
  const search = await open(page);
  await search.fill("panel");
  await page.getByRole("combobox", { name: "Current team" }).click();
  await page.getByRole("option").filter({ hasText: "Synthetic other team" }).click();
  await expect(page.getByRole("combobox", { name: "Search workspace" })).toHaveValue("");
  await page.getByRole("combobox", { name: "Search workspace" }).fill("panel");
  await expect(results(page).getByRole("status")).toHaveText("No matching recent team records.");
  await expect(results(page).getByRole("group", { name: /Matching/ })).toHaveCount(0);
});

test("the workspace chooser searches pages without a team inbox or team record reads", async ({ page }) => {
  const search = await open(page);
  await search.fill("all workspaces");
  await results(page).getByRole("button", { name: "All workspaces", exact: true }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toHaveCount(0);
  const chooserSearch = page.getByRole("combobox", { name: "Search workspace", exact: true });
  await chooserSearch.fill("panel");
  await expect(results(page).getByRole("status")).toHaveText("No matching workspace pages.");
  await expect(results(page).getByRole("group", { name: /Matching/ })).toHaveCount(0);
});

test("mobile navigation remains reachable while a topbar popover is open", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await page.getByRole("button", { name: "Notifications", exact: true }).click();
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Navigation", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Navigation", exact: true })).toBeHidden();
});

for (const scenario of ["notifications-pending", "notifications-uncertain"]) {
  test(`${scenario} preserves navigation locks in the topbar`, async ({ page }) => {
    const search = await open(page, scenario);
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    await page.getByRole("button", { name: "Mark Synthetic panel issue 1 read", exact: true }).click();
    await expect(search).toBeDisabled();
    await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    await expect(page.getByRole("button", { name: "Mark Synthetic panel issue 1 read", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Inspect write count" }).click();
    await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("1");
  });
}

test("both themes keep topbar and popovers in bounds at desktop, tablet and narrow mobile sizes", async ({ page }) => {
  test.setTimeout(60000);
  await mkdir("artifacts/topbar-responsive-review", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 1024, 768, 767, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["light", "dark"]) {
      const search = await open(page, "notifications-long");
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      await page.addStyleTag({ content: ".fixture-controls { display: none; }" });
      await page.screenshot({ path: `artifacts/topbar-responsive-review/${theme}-${width}-closed.png`, fullPage: true, animations: "disabled" });
      if (width >= 768) {
        await expect(page.getByRole("button", { name: "Navigation", exact: true })).toHaveCount(0);
        await search.fill("panel");
        await expect(results(page).getByRole("group", { name: "Matching reports" }).getByRole("button").first()).toContainText("<script>literal search</script>");
        expect((await results(page).getByRole("group", { name: "Matching reports" }).getByRole("button").first().boundingBox())!.height).toBeLessThan(140);
        await expect(results(page).locator("script")).toHaveCount(0);
        for (const selector of [".workspace-topbar", ".topbar-search-field", ".workspace-search-results"]) {
          const rect = await page.locator(selector).boundingBox();
          expect(rect!.x).toBeGreaterThanOrEqual(0);
          expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
        }
        const field = (await page.locator(".topbar-search-field").boundingBox())!;
        expect(field.width).toBeLessThanOrEqual(288);
        expect(field.height).toBeLessThanOrEqual(40);
        await expect(page.locator(".search-shortcut")).toBeVisible();
        await page.screenshot({ path: `artifacts/topbar-responsive-review/${theme}-${width}-search.png`, fullPage: true, animations: "disabled" });
      } else {
        await expect(search).toHaveCount(0);
        await expect(page.locator(".workspace-search-results")).toBeHidden();
        const bell = (await page.getByRole("button", { name: "Notifications", exact: true }).boundingBox())!;
        const navigation = (await page.getByRole("button", { name: "Navigation", exact: true }).boundingBox())!;
        expect(bell.x + bell.width).toBeLessThanOrEqual(navigation.x);
        expect(Math.abs(bell.y - navigation.y)).toBeLessThan(2);
        expect(navigation.width).toBeGreaterThanOrEqual(44);
        expect(navigation.height).toBeGreaterThanOrEqual(44);
        await expect(page.locator(".workspace-body > .mobile-bar")).toHaveCount(0);
      }
      await page.getByRole("button", { name: "Notifications", exact: true }).click();
      const rect = await page.locator(".notification-content").boundingBox();
      if (width < 768) {
        expect(rect!.width).toBeLessThanOrEqual(320);
        expect(rect!.x).toBeGreaterThanOrEqual(24);
        expect(rect!.x + rect!.width).toBeLessThanOrEqual(width - 24);
      }
      expect((await page.locator(".notification-summary h3").first().boundingBox())!.height).toBeLessThanOrEqual(72);
      expect(rect!.x).toBeGreaterThanOrEqual(0);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
      expect(rect!.y + rect!.height).toBeLessThanOrEqual(900);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `artifacts/topbar-responsive-review/${theme}-${width}-notifications.png`, fullPage: true, animations: "disabled" });
    }
  }
  expect(errors).toEqual([]);
});

test("short mobile screens keep the last notification action reachable by keyboard", async ({ page }) => {
  for (const height of [568, 480]) {
    await page.setViewportSize({ width: 320, height });
    for (const theme of ["light", "dark"]) {
      await open(page);
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      await page.getByRole("button", { name: "Notifications", exact: true }).click();
      const last = page.getByRole("button", { name: "Mark Synthetic panel issue 4 unread", exact: true });
      await last.focus();
      await expect(last).toBeFocused();
      const bounds = (await last.boundingBox())!;
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(height);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeFocused();
    }
  }
});

for (const [platform, modifier, hint, shortcut] of [["Win32", "Control", "CtrlX", "Control+X"], ["MacIntel", "Meta", "⌘X", "Meta+X"]]) {
  test(`${platform} displays its compact shortcut and opens search from outside an editor`, async ({ page }) => {
    await page.addInitScript(value => Object.defineProperty(navigator, "platform", { value, configurable: true }), platform);
    const search = await open(page);
    await expect(page.locator(".search-shortcut")).toHaveText(hint);
    await expect(search).toHaveAttribute("aria-keyshortcuts", shortcut);
    await page.locator("#workspace-title").focus();
    await page.keyboard.press(`${modifier}+x`);
    await expect(search).toBeFocused();
    await expect(results(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(results(page)).toBeHidden();
  });
}

test("the search shortcut preserves Cut in text fields, contenteditable regions and search itself", async ({ page }) => {
  const search = await open(page);
  for (const tag of ["input", "textarea", "div"]) {
    for (const modifier of ["ctrlKey", "metaKey"] as const) {
      const permitted = await page.evaluate(({ tag, modifier }) => {
        const editor = document.createElement(tag);
        if (tag === "div") editor.contentEditable = "true";
        document.body.append(editor); editor.focus();
        const allowed = editor.dispatchEvent(new KeyboardEvent("keydown", { key: "x", [modifier]: true, bubbles: true, cancelable: true }));
        editor.remove(); return allowed;
      }, { tag, modifier });
      expect(permitted).toBe(true);
      await expect(results(page)).toBeHidden();
    }
  }
  await search.fill("panel");
  const permitted = await search.evaluate(element => element.dispatchEvent(new KeyboardEvent("keydown", { key: "x", ctrlKey: true, bubbles: true, cancelable: true })));
  expect(permitted).toBe(true);
  await expect(search).toHaveValue("panel");
});

test("resizing to mobile closes search and clears records without providing a mobile shortcut", async ({ page }) => {
  const search = await open(page);
  await search.fill("panel");
  await expect(results(page).getByRole("group", { name: "Matching reports" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("combobox", { name: "Search workspace" })).toHaveCount(0);
  await expect(results(page)).toBeHidden();
  await page.locator("#workspace-title").focus();
  await page.keyboard.press("Control+x");
  await expect(results(page)).toBeHidden();
  await page.getByRole("button", { name: "Inspect write count" }).click();
  await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("0");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("combobox", { name: "Search workspace" })).toHaveValue("");
  await expect(results(page)).toBeHidden();
});

for (const scenario of ["notifications-pending", "notifications-uncertain"]) {
  test(`${scenario} survives a desktop-to-mobile resize without losing its write lock`, async ({ page }) => {
    const search = await open(page, scenario);
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    await page.getByRole("button", { name: "Mark Synthetic panel issue 1 read", exact: true }).click();
    await expect(search).toBeDisabled();
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Inspect write count" }).click();
    await expect(page.getByLabel("Notification writes", { exact: true })).toHaveText("1");
    await page.locator("#workspace-title").focus();
    await page.keyboard.press("Control+x");
    await expect(results(page)).toBeHidden();
    if (scenario === "notifications-pending") {
      await page.getByRole("button", { name: "Resolve notification save" }).click();
      await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeEnabled();
      await page.getByRole("button", { name: "Notifications", exact: true }).click();
      await expect(page.getByText("Marked read.", { exact: true })).toBeVisible();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    if (scenario === "notifications-uncertain") await expect(page.getByRole("combobox", { name: "Search workspace" })).toBeDisabled();
    else await expect(page.getByRole("combobox", { name: "Search workspace" })).toBeEnabled();
  });
}
