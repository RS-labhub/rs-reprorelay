import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
async function reports(page: Page, scenario = "reports") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
}
async function openSaved(page: Page, scenario = "reports") {
  await reports(page, scenario);
  await page.getByRole("button", { name: "Open report Synthetic discount bug", exact: true }).click();
}
async function choose(page: Page, label: string, value: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option").filter({ hasText: value }).click();
}
async function fillReport(page: Page, title = "  Synthetic new bug  ", description = "  Observed a duplicate discount. Expected one discount.  ") {
  await page.getByRole("button", { name: "New report", exact: true }).click();
  await choose(page, "Approved target", "Synthetic checkout");
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Bug description", exact: true }).fill(description);
}
async function fillAssertion(page: Page, expected = "$78") {
  await page.getByRole("textbox", { name: "Relative path", exact: true }).fill("/checkout");
  await page.getByRole("textbox", { name: "Test ID for action 1", exact: true }).fill("total");
  await page.getByRole("textbox", { name: "Expected text for action 1", exact: true }).fill(expected);
}
async function preview(page: Page) {
  await page.getByRole("button", { name: "Validate and preview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review this exact plan", exact: true })).toBeFocused();
}

test("reports remain team-scoped, readable and navigable without claiming execution or fake outcomes", async ({ page }) => {
  await reports(page);
  await expect(page.getByRole("list", { name: "Team reports", exact: true })).toContainText("Synthetic discount bug");
  await expect(page.getByText("1 recent report shown (up to 100)")).toBeVisible();
  await page.getByRole("button", { name: "Open report Synthetic discount bug" }).click();
  await expect(page.getByRole("heading", { name: "Synthetic discount bug", exact: true })).toBeFocused();
  await expect(page.locator(".report-description")).toContainText("Observed: two discounts.");
  await expect(page.getByRole("heading", { name: "Reproduction plan", exact: true })).toBeVisible();
  await expect(page.getByText("No plan has been requested for this report.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Approve run|Execute|Pair worker/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to reports", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Team reports", exact: true })).toBeVisible();
  await expect(page.getByLabel("Report saves")).toHaveText("0");
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("0");
});

test("report intake validates explicit enabled-target choice and bounded prose before any save", async ({ page }) => {
  await reports(page, "reports-empty");
  await expect(page.getByRole("heading", { name: "No bug reports yet" })).toBeVisible();
  await page.getByRole("button", { name: "New report" }).click();
  const target = page.getByRole("combobox", { name: "Approved target", exact: true });
  await expect(target).toBeFocused();
  await expect(target).toContainText("Choose an enabled target");
  await page.getByRole("textbox", { name: "Report title" }).fill(" ");
  await page.getByRole("button", { name: "Save report" }).click();
  await expect(page.getByText("Review the 3 marked fields. No report was saved.")).toBeVisible();
  await expect(page.getByLabel("Report saves")).toHaveText("0");
  await target.click();
  await expect(page.getByRole("option").filter({ hasText: "Disabled synthetic target" })).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("option").filter({ hasText: "Synthetic checkout" }).click();
  await page.getByRole("textbox", { name: "Report title" }).fill("  Synthetic intake bug  ");
  await page.getByRole("textbox", { name: "Bug description" }).fill("  Expected one discount, observed two.  ");
  await expect(page.getByRole("textbox", { name: "Report title" })).toHaveAttribute("maxlength", "160");
  await expect(page.getByRole("textbox", { name: "Bug description" })).toHaveAttribute("maxlength", "4000");
  await page.getByRole("button", { name: "Save report" }).click();
  await expect(page.getByRole("heading", { name: "Synthetic intake bug", exact: true })).toBeFocused();
  await expect(page.locator(".report-description")).toHaveText("Expected one discount, observed two.");
  await expect(page.getByLabel("Report saves")).toHaveText("1");
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("0");
});

test("report detail groups the bug and target before steps, sessions and run history", async ({ page }) => {
  await openSaved(page, "reports-stored");
  await expect(page.getByRole("heading", { name: "Report details", exact: true })).toBeVisible();
  await expect(page.locator(".report-metadata")).toContainText("Synthetic checkout");
  await expect(page.locator(".report-metadata")).toContainText("https://fixture.reprorelay.dev");
  const links = page.getByRole("navigation", { name: "Report sections", exact: true });
  await expect(links.getByRole("link")).toHaveText(["Reproduction plan", "Saved sessions", "Run requests (1)"]);
  const headingIds = await page.locator(".report-detail h3").evaluateAll(elements => elements.map(element => element.id).filter(Boolean));
  expect(headingIds).toEqual(["saved-report-title", "plan-editor-heading", "session-history-heading", "stored-requests-heading", "report-deletion-heading"]);
  await expect(page.locator(".report-identifier code")).not.toBeVisible();
  await page.getByText("Report identifier", { exact: true }).click();
  await expect(page.locator(".report-identifier code")).toHaveText("synthetic_report_1");
  await links.getByRole("link", { name: "Run requests (1)", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Run requests", exact: true })).toBeInViewport();
  await expect(page.getByRole("list", { name: "Stored plan requests", exact: true })).toContainText("Awaiting approval");
  await page.getByText("Review stored plan", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true })).toContainText("$78");
  await links.getByRole("link", { name: "Reproduction plan", exact: true }).click();
  await page.getByRole("button", { name: "Record session", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Record a session", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page.getByRole("button", { name: "Record session", exact: true })).toBeFocused();
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("0");
});

test("report content and expected text are displayed literally and never become markup or network requests", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await reports(page);
  await fillReport(page, 'Literal <img src="https://no-request.reprorelay.dev/image">', "Description <strong>must remain literal</strong>.");
  await page.getByRole("button", { name: "Save report" }).click();
  await expect(page.getByRole("heading", { name: 'Literal <img src="https://no-request.reprorelay.dev/image">', exact: true })).toBeVisible();
  await expect(page.locator(".saved-report img, .saved-report strong")).toHaveCount(0);
  await fillAssertion(page, "<b>Literal expected text</b>");
  await preview(page);
  await expect(page.locator(".expected-text pre")).toHaveText("<b>Literal expected text</b>");
  await expect(page.locator(".expected-text b")).toHaveCount(0);
  expect(external).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).every((key) => key === "reprorelay-theme"))).toBe(true);
});

test("viewers read stored immutable plans but never get write controls", async ({ page }) => {
  await openSaved(page, "reports-viewer");
  await expect(page.getByRole("button", { name: "New report" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Relative path" })).toHaveCount(0);
  await expect(page.getByText("Your role can read saved plans but cannot request a new run.")).toBeVisible();
  await page.getByText("Review stored plan", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true })).toContainText("$78");
  await expect(page.getByRole("list", { name: "Stored plan requests", exact: true })).toContainText("Awaiting approval");
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  for (const role of ["developer", "admin"]) {
    await openSaved(page, `reports-${role}`);
    await expect(page.getByRole("textbox", { name: "Relative path" })).toBeVisible();
  }
});

test("empty, loading, disabled-target and wrong-team report states do not expose premature or cross-team controls", async ({ page }) => {
  for (const scenario of ["reports-no-targets", "reports-disabled"]) {
    await reports(page, scenario);
    await expect(page.getByRole("button", { name: "New report" })).toBeDisabled();
    await expect(page.getByText("No enabled approved target is available.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Open report Synthetic discount bug" }).click();
    await expect(page.getByRole("textbox", { name: "Relative path" })).toHaveCount(0);
  }
  await reports(page, "reports-loading");
  await expect(page.getByRole("status").filter({ hasText: "Loading reports and approved targets" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New report" })).toHaveCount(0);
  await openSaved(page, "reports-detail-loading");
  await expect(page.getByRole("status").filter({ hasText: "Loading the saved report" })).toBeVisible();
  await openSaved(page, "reports-wrong-team");
  await expect(page.getByRole("alert")).toContainText("not available in the selected team");
  await expect(page.locator(".saved-report")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Relative path" })).toHaveCount(0);
});

test("pending report saves block duplicate submission, draft discard and team navigation", async ({ page }) => {
  await reports(page, "reports-create-pending");
  await fillReport(page);
  await page.getByRole("button", { name: "Save report" }).dblclick();
  await expect(page.getByRole("button", { name: "Saving report…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back to reports" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Discard draft", exact: true })).toBeDisabled();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByRole("button", { name: "All workspaces" })).toBeDisabled();
  await expect(page.getByLabel("Report saves")).toHaveText("1");
  await page.getByRole("button", { name: "Resolve report write" }).click();
  await expect(page.getByRole("heading", { name: "Synthetic new bug", exact: true })).toBeVisible();
  await expect(page.locator("#desktop-team")).toBeEnabled();
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("0");
});

test("uncertain or denied report saves cannot be replayed and never reveal provider payloads", async ({ page }) => {
  for (const scenario of ["reports-create-failed", "reports-create-denied", "reports-opaque-error"]) {
    await reports(page, scenario);
    await fillReport(page);
    await page.getByRole("button", { name: "Save report" }).click();
    await expect(page.getByRole("alert")).toContainText(scenario === "reports-create-denied" ? "Report records are hidden" : "The change was not confirmed");
    await expect(page.getByRole("link", { name: "Reload workspace" })).toBeVisible();
    await expect(page.locator("#desktop-team")).toBeDisabled();
    await expect(page.getByLabel("Report saves")).toHaveText("1");
    await expect(page.locator("body")).not.toContainText("raw provider payload");
    if (scenario === "reports-create-denied") await expect(page.getByRole("textbox", { name: "Report title" })).toHaveCount(0);
    else await expect(page.getByRole("button", { name: "Save report" })).toBeDisabled();
  }
});

test("plan validation rejects unsupported paths, arbitrary selectors and missing assertions before any request", async ({ page }) => {
  await openSaved(page);
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await page.getByRole("button", { name: "Validate and preview" }).click();
  await expect(page.locator("#plan-errors")).toBeFocused();
  await expect(page.locator("#step-1-testid-error")).toContainText("test ID");
  await expect(page.locator("#step-1-expected-error")).toContainText("1 to 300");
  await fillAssertion(page);
  for (const path of ["https://outside.reprorelay.dev", "//outside", "/?q=1", "/#fragment", "/%2fescape"]) {
    await page.getByRole("textbox", { name: "Relative path" }).fill(path);
    await page.getByRole("button", { name: "Validate and preview" }).click();
    await expect(page.locator("#plan-path-error")).toContainText("relative pathname");
    await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  }
  await page.getByRole("textbox", { name: "Relative path" }).fill("/checkout");
  await page.getByRole("textbox", { name: "Test ID for action 1", exact: true }).fill("body > a");
  await page.getByRole("button", { name: "Validate and preview" }).click();
  await expect(page.locator("#step-1-testid-error")).toContainText("Arbitrary selectors are not supported");
  await page.getByRole("textbox", { name: "Test ID for action 1", exact: true }).fill("discount");
  await choose(page, "Action type for action 1", "Click");
  await page.getByRole("button", { name: "Validate and preview" }).click();
  await expect(page.locator("#plan-errors")).toContainText("at least one Assert text");
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("0");
});

test("ordered editing and review submit only the exact canonical snapshot, stored awaiting approval", async ({ page }) => {
  await openSaved(page);
  await page.getByRole("textbox", { name: "Relative path" }).fill("/checkout");
  await choose(page, "Action type for action 1", "Click");
  await page.getByRole("textbox", { name: "Test ID for action 1", exact: true }).fill("discount");
  await page.getByRole("button", { name: "Add action" }).click();
  await page.getByRole("textbox", { name: "Test ID for action 2", exact: true }).fill("total");
  await page.getByRole("textbox", { name: "Expected text for action 2", exact: true }).fill(" $78 ");
  await preview(page);
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("0");
  await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true }).getByRole("listitem").first()).toContainText("Click");
  await page.getByRole("button", { name: "Move action 2 up" }).click();
  await expect(page.getByRole("combobox", { name: "Action type for action 1", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Expected text for action 1", exact: true })).toHaveValue(" $78 ");
  await page.getByRole("button", { name: "Move action 1 down" }).click();
  await preview(page);
  await page.getByRole("button", { name: "Request independent approval" }).click();
  await expect(page.getByRole("heading", { name: "Plan requested, awaiting approval", exact: true })).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Relative path" })).toHaveCount(0);
  expect(JSON.parse(await page.getByLabel("Last synthetic plan").textContent() ?? "{}")).toEqual({ reportId: "synthetic_report_1", path: "/checkout", actions: [{ kind: "click", selector: '[data-testid="discount"]' }, { kind: "assert_text", selector: '[data-testid="total"]', expected: " $78 " }] });
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("1");
  await expect(page.getByRole("list", { name: "Stored plan requests", exact: true })).toContainText("Awaiting approval");
  await page.getByText("Review stored plan", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Stored plan requests", exact: true })).toContainText('[data-testid="total"]');
  await expect(page.getByRole("button", { name: /Approve run|Start browser|Execute run/ })).toHaveCount(0);
});

test("every draft edit invalidates the review and action count stays within 1 to 12", async ({ page }) => {
  await openSaved(page);
  await fillAssertion(page);
  await preview(page);
  await page.getByRole("textbox", { name: "Expected text for action 1", exact: true }).fill("$79");
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await preview(page);
  await page.getByRole("textbox", { name: "Relative path" }).fill("/fixed");
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await preview(page);
  await page.getByRole("textbox", { name: "Test ID for action 1", exact: true }).fill("fixed-total");
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await preview(page);
  await page.getByRole("button", { name: "Add action" }).click();
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove action 2", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Action type for action 1", exact: true })).toBeFocused();
  for (let i = 1; i < 12; i++) await page.getByRole("button", { name: "Add action", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add action", exact: true })).toBeDisabled();
  await expect(page.getByText("12 of 12 actions", { exact: true })).toBeVisible();
  for (let i = 12; i > 1; i--) await page.getByRole("button", { name: `Remove action ${i}`, exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove action 1", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add action", exact: true })).toBeEnabled();
});

test("pending plan requests freeze the editor and preview, prevent repeats and unlock only on confirmation", async ({ page }) => {
  await openSaved(page, "reports-plan-pending");
  await fillAssertion(page);
  await preview(page);
  await page.getByRole("button", { name: "Request independent approval" }).dblclick();
  await expect(page.getByRole("button", { name: "Requesting approval…" })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "Relative path" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Add action" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back to reports" })).toHaveCount(0);
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("1");
  await page.getByRole("button", { name: "Resolve report write" }).click();
  await expect(page.getByRole("heading", { name: "Plan requested, awaiting approval", exact: true })).toBeVisible();
  await expect(page.locator("#desktop-team")).toBeEnabled();
});

test("uncertain and denied plan requests hide or lock old content instead of replaying mutations", async ({ page }) => {
  for (const scenario of ["reports-plan-failed", "reports-plan-denied"]) {
    await openSaved(page, scenario);
    await fillAssertion(page);
    await preview(page);
    await page.getByRole("button", { name: "Request independent approval" }).click();
    await expect(page.getByRole("alert")).toContainText(scenario === "reports-plan-denied" ? "Report records are hidden" : "The change was not confirmed");
    await expect(page.getByRole("link", { name: "Reload workspace" })).toBeVisible();
    await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("1");
    await expect(page.locator("body")).not.toContainText("raw provider payload");
    if (scenario === "reports-plan-denied") await expect(page.locator(".saved-report")).toHaveCount(0);
    else await expect(page.getByRole("button", { name: "Request independent approval" })).toBeDisabled();
  }
});

test("target changes discard local plans and stale target denials cannot silently resubmit", async ({ page }) => {
  await openSaved(page);
  await fillAssertion(page);
  await preview(page);
  await page.getByRole("button", { name: "Disable report target" }).click();
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Relative path" })).toHaveCount(0);
  await page.getByRole("button", { name: "Enable report target" }).click();
  await expect(page.getByRole("textbox", { name: "Relative path" })).toHaveValue("/");
  await expect(page.getByRole("button", { name: "Request independent approval" })).toHaveCount(0);
  await openSaved(page, "reports-target-race");
  await fillAssertion(page);
  await preview(page);
  await page.getByRole("button", { name: "Request independent approval" }).click();
  await expect(page.getByRole("alert")).toContainText("target is unavailable or disabled");
  await expect(page.getByRole("button", { name: "Request independent approval" })).toBeDisabled();
  await expect(page.getByLabel("Plan requests", { exact: true })).toHaveText("1");
});

test("team, role and session changes discard report drafts and reviewed plans", async ({ page }) => {
  await openSaved(page);
  await fillAssertion(page);
  await preview(page);
  await page.locator("#desktop-team").click();
  await page.getByRole("option").filter({ hasText: "Checkout engineering" }).click();
  await expect(page.getByRole("heading", { name: "Review this exact plan" })).toHaveCount(0);
  await expect(page.locator(".saved-report")).toHaveCount(0);
  await openSaved(page);
  await fillAssertion(page);
  await page.getByRole("button", { name: "Simulate role demotion" }).click();
  await expect(page.getByRole("textbox", { name: "Relative path" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New report" })).toHaveCount(0);
  await reports(page);
  await fillReport(page, "Unsaved private draft");
  await page.getByRole("button", { name: "Simulate session loss" }).click();
  await expect(page.getByRole("textbox", { name: "Report title" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Reports", exact: true })).toHaveCount(0);
});

test("a late plan response after membership loss cannot restore private content or obsolete locks", async ({ page }) => {
  await openSaved(page, "reports-plan-pending");
  await fillAssertion(page);
  await preview(page);
  await page.getByRole("button", { name: "Request independent approval" }).click();
  await page.getByRole("button", { name: "Remove all memberships" }).click();
  await expect(page.locator(".saved-report")).toHaveCount(0);
  await page.getByRole("button", { name: "Resolve report write" }).click();
  await expect(page.getByRole("heading", { name: "Plan requested, awaiting approval" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No teams yet", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Run requested" })).toHaveCount(0);
});

test("report and plan forms remain keyboard-usable without overflow in both themes at shipped widths", async ({ page }) => {
  test.setTimeout(90000);
  await mkdir(".impeccable/review/reports", { recursive: true });
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await reports(page);
      await page.getByRole("button", { name: "New report" }).click();
      const target = page.getByRole("combobox", { name: "Approved target", exact: true });
      await expect(target).toBeFocused();
      await target.press("Enter");
      await expect(page.getByRole("option").filter({ hasText: "Synthetic checkout" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(target).toContainText("Synthetic checkout");
      await target.press("Tab");
      await expect(page.getByRole("textbox", { name: "Report title" })).toBeFocused();
      await page.getByRole("textbox", { name: "Report title" }).fill("Checkout applies the same discount twice");
      await page.getByRole("textbox", { name: "Bug description" }).fill("Observed: two discounts reduce the total twice.\nExpected: the discount applies once.");
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `.impeccable/review/reports/intake-${theme}-${width}.png`, fullPage: true });
      await page.getByRole("button", { name: "Discard draft" }).click();
      await page.getByRole("button", { name: "Open report Synthetic discount bug" }).click();
      await fillAssertion(page);
      await preview(page);
      await expect(page.getByRole("list", { name: "Reviewed plan actions" })).toContainText('[data-testid="total"]');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `.impeccable/review/reports/preview-${theme}-${width}.png`, fullPage: true });
    }
  }
  expect(pageErrors).toEqual([]);
  expect(external).toEqual([]);
  await writeFile(".impeccable/review/reports/metrics.json", JSON.stringify({ source: "Synthetic reports fixture, not live accounts", widths: [1440, 1024, 390, 320], themes: ["light", "dark"], pageErrors, externalRequests: external }, null, 2));
});
