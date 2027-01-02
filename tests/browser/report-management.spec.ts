import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
async function open(page: Page, scenario = "reports") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Platform reliability workspace", exact: true }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Open report Synthetic discount bug", exact: true }).click();
}
async function edit(page: Page, scenario = "reports") {
  await open(page, scenario);
  await page.getByRole("button", { name: "Edit report", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Report title", exact: true })).toBeFocused();
}
async function dialog(page: Page, scenario = "reports") {
  await open(page, scenario);
  await page.getByRole("button", { name: "Delete report", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "Delete this report?", exact: true });
  await expect(confirmation.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  return confirmation;
}
async function control(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true, includeHidden: true }).evaluate((element: HTMLButtonElement) => element.click());
}

test("inline editing validates, cancels without a write, saves literal text and preserves plan history", async ({ page }) => {
  await edit(page, "reports-stored");
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Unsaved title");
  await page.getByRole("button", { name: "Cancel editing", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit report", exact: true })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Synthetic discount bug", exact: true })).toBeVisible();
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Edit report", exact: true }).click();
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill(" ");
  await page.getByRole("textbox", { name: "Bug description", exact: true }).fill(" ");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Report title", exact: true })).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(2);
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("0");
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("  Updated <img> report  ");
  await page.getByRole("textbox", { name: "Bug description", exact: true }).fill("  Literal <strong>description</strong>.  ");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Updated <img> report", exact: true })).toBeVisible();
  await expect(page.locator(".report-description")).toHaveText("Literal <strong>description</strong>.");
  await expect(page.locator(".saved-report img, .saved-report strong")).toHaveCount(0);
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("1");
  const payload = JSON.parse(await page.getByLabel("Last report management payload").textContent() ?? "{}");
  expect(payload).toMatchObject({ title: "Updated <img> report", description: "Literal <strong>description</strong>.", expected: { title: "Synthetic discount bug", revision: 0 } });
  await expect(page.getByRole("list", { name: "Stored plan requests", exact: true })).toContainText("Awaiting approval");
  await page.getByText("Review stored plan", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true })).toContainText("$78");
});

test("viewers have no edit or delete controls, while writers can edit a disabled target's report", async ({ page }) => {
  await open(page, "reports-viewer");
  await expect(page.getByRole("button", { name: /^(Edit report|Delete report)$/ })).toHaveCount(0);
  await edit(page, "reports-disabled");
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Disabled target, corrected title");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Disabled target, corrected title", exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Relative path", exact: true })).toHaveCount(0);
});

test("pending edits freeze fields and navigation and prevent duplicate submissions", async ({ page }) => {
  await edit(page, "reports-edit-pending");
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Confirmed title");
  await page.getByRole("button", { name: "Save changes", exact: true }).dblclick();
  await expect(page.getByRole("textbox", { name: "Report title", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Cancel editing", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Delete report", exact: true })).toBeDisabled();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("1");
  await control(page, "Resolve report management write");
  await expect(page.getByRole("heading", { name: "Confirmed title", exact: true })).toBeVisible();
  await expect(page.locator("#desktop-team")).toBeEnabled();
});

for (const failure of ["denied", "failed", "stale"]) test(`a ${failure} edit clears or locks obsolete drafts without replay`, async ({ page }) => {
  await edit(page, `reports-edit-${failure}`);
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Unconfirmed private draft");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(failure === "denied" ? "access could not be confirmed" : failure === "stale" ? "report changed" : "change was not confirmed");
  await expect(page.getByRole("textbox", { name: "Report title", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("1");
  await expect(page.locator("body")).not.toContainText("raw provider payload");
});

test("reactive report changes dispose the old edit and deletion confirmation", async ({ page }) => {
  await edit(page);
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Obsolete edit");
  await control(page, "Change report externally");
  await expect(page.getByRole("heading", { name: "Changed by another teammate", exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Report title", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Delete report", exact: true }).click();
  await control(page, "Change report externally");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("0");
});

test("deletion starts with consequence review, supports cancel, then returns to the report list", async ({ page }) => {
  const confirmation = await dialog(page);
  await expect(confirmation).toContainText("Audit history is retained");
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("0");
  await confirmation.getByRole("button", { name: "Keep unchanged", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete report", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Delete report", exact: true }).click();
  await confirmation.getByRole("button", { name: "Confirm report deletion", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No bug reports yet", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Back to reports", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("1");
  expect(JSON.parse(await page.getByLabel("Last report management payload").textContent() ?? "{}")).toMatchObject({ reviewedDeletion: true, reportId: "synthetic_report_1", expected: { revision: 0 } });
});

for (const scenario of ["reports-stored", "reports-session-linked"]) test(`${scenario} prevents deletion while retaining edit`, async ({ page }) => {
  await open(page, scenario);
  await expect(page.getByRole("button", { name: "Delete report", exact: true })).toBeDisabled();
  await expect(page.getByText("This report has linked runs or saved sessions and cannot be deleted.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit report", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("0");
});

test("a newly linked session closes an open deletion confirmation", async ({ page }) => {
  await dialog(page);
  await control(page, "Link a saved session externally");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete report", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("0");
});

test("pending deletion locks confirmation, Escape and workspace navigation without a duplicate write", async ({ page }) => {
  const confirmation = await dialog(page, "reports-delete-pending");
  await confirmation.getByRole("button", { name: "Confirm report deletion", exact: true }).dblclick();
  await expect(confirmation.getByRole("button", { name: "Deleting report…", exact: true })).toBeDisabled();
  await expect(confirmation.getByRole("button", { name: "Keep unchanged", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeVisible();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("1");
  await control(page, "Resolve report management write");
  await expect(page.getByRole("heading", { name: "No bug reports yet", exact: true })).toBeVisible();
});

for (const failure of ["denied", "failed", "stale", "race"]) test(`a ${failure} deletion retains the report and never navigates on an unconfirmed result`, async ({ page }) => {
  const confirmation = await dialog(page, `reports-delete-${failure}`);
  await confirmation.getByRole("button", { name: "Confirm report deletion", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toBeVisible();
  if (failure !== "denied") await expect(page.getByRole("heading", { name: "Synthetic discount bug", exact: true })).toBeVisible();
  await expect(page.getByLabel("Report management writes", { exact: true })).toHaveText("1");
  await expect(page.getByRole("heading", { name: "No bug reports yet", exact: true })).toHaveCount(0);
});

test("role loss discards edits and a late save cannot restore them", async ({ page }) => {
  await edit(page, "reports-edit-pending");
  await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Late title");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await control(page, "Simulate role demotion");
  await expect(page.getByRole("textbox", { name: "Report title", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Edit report|Delete report)$/ })).toHaveCount(0);
  await control(page, "Resolve report management write");
  await expect(page.getByRole("textbox", { name: "Report title", exact: true })).toHaveCount(0);
});

test("edit and delete confirmation fit both themes at desktop and narrow widths", async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await mkdir("artifacts/report-management", { recursive: true });
  for (const theme of ["light", "dark"] as const) for (const width of [1440, 1024, 390, 320]) {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width, height: 900 });
    await edit(page);
    await page.getByRole("textbox", { name: "Report title", exact: true }).fill("Synthetic title ".repeat(9));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/report-management/edit-${theme}-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Cancel editing", exact: true }).click();
    await page.getByRole("button", { name: "Delete report", exact: true }).click();
    const confirmation = page.getByRole("dialog");
    await expect(confirmation.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
    expect(await confirmation.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/report-management/delete-${theme}-${width}.png` });
    await page.keyboard.press("Escape");
    await expect(confirmation).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
