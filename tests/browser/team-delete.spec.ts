import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const name = "Empty engineering";
async function open(page: Page, scenario = "delete-ready") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: `Open ${name} workspace` }).click();
  await expect(page.getByRole("heading", { name: "Team context", exact: true })).toBeVisible();
}
async function review(page: Page) {
  await page.getByRole("button", { name: "Delete empty team", exact: true }).click();
  return page.getByRole("dialog", { name: "Delete this empty team?", exact: true });
}
async function prepare(page: Page) {
  const dialog = await review(page);
  await dialog.getByRole("textbox", { name: "Type the exact team name" }).fill(name);
  await dialog.getByRole("checkbox").check();
  return dialog;
}
async function confirm(page: Page) { const dialog = await prepare(page); await dialog.getByRole("button", { name: "Confirm team deletion", exact: true }).click(); }
async function control(page: Page, label: string) {
  // Test-state changes only, never activation of application controls through an inert dialog.
  await page.getByRole("button", { name: label, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
}

test("legacy access uses the current account and scoped invite events, with paged history", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/workspace/member-profile", route => {
    reads++;
    const membershipId = route.request().headers()["x-membership-id"];
    const self = membershipId === "synthetic_deleting_owner";
    return route.fulfill({ json: { membershipId, name: self ? "Robin Example" : "Casey Example", email: self ? "robin@example.test" : "casey@example.test" } });
  });
  await open(page, "delete-legacy");
  await page.getByRole("link", { name: "Access settings" }).click();
  const history = page.locator(".invitation-history");
  await expect(history).toContainText("Created by Robin Example");
  await expect(history).not.toContainText("user_elsewhere");
  await expect(history.locator(".settings-row")).toHaveCount(5);
  await history.getByText("1 of 1 joined").click();
  await expect(history.locator("details li")).toHaveText("Casey Example");
  await expect(history).not.toContainText(/user_/);
  await expect(history.locator("details li")).toBeVisible();
  await expect(history.getByRole("button", { name: /Delete unused/ })).toHaveCount(0);
  await history.getByRole("button", { name: "Next" }).click();
  await expect(history.locator(".settings-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Members", exact: true }).click();
  await expect(page.getByText("Invited by Robin Example")).toBeVisible();
  await expect(page.getByText("robin@example.test")).toBeVisible();
  await expect(page.getByText("Casey Example", { exact: true })).toBeVisible();
  await expect(page.getByText("casey@example.test")).toBeVisible();
  expect(reads).toBe(2);
  await expect(page.locator(".member-profile").first()).not.toContainText("?");
  await page.locator(".workspace-main").screenshot({ path: ".impeccable/review/team-delete/access-legacy.png" });
});

test("member rows distinguish a WorkOS failure from a missing name without showing provider details", async ({ page }) => {
  await page.route("**/api/workspace/member-profile", route => route.fulfill({ status: 502, body: "internal provider detail" }));
  await open(page, "delete-legacy");
  await page.getByRole("link", { name: "Access settings" }).click();
  await page.getByRole("button", { name: "Members", exact: true }).click();
  const guest = page.locator(".member-profile").nth(1);
  await expect(guest).toContainText("We couldn’t load this profile. Reopen Access settings to try again.");
  await expect(guest).not.toContainText(/WorkOS|user_/);
  await expect(guest).not.toContainText("internal provider detail");
  const errors: string[] = [];
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/api/workspace/member-profile", route => {
    const membershipId = route.request().headers()["x-membership-id"];
    const self = membershipId === "synthetic_deleting_owner";
    return route.fulfill({ json: { membershipId, name: self ? "Robin Updated" : "Casey Example", email: self ? "robin@example.test" : "casey@example.test" } });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(guest).toContainText("Casey Example");
  await expect(guest).toContainText("casey@example.test");
  await expect(page.locator(".member-heading").filter({ hasText: "Robin Updated" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("an open owner roster reacts to confirmation and drops contact details on demotion", async ({ page }) => {
  let confirmed = false;
  await page.route("**/api/workspace/member-profile", route => {
    const headers = route.request().headers();
    const membershipId = headers["x-membership-id"];
    if (membershipId !== "synthetic_guest") return route.fulfill({ json: { membershipId, name: "Robin Example" } });
    if (!confirmed) return route.fulfill({ status: 403 });
    const owner = headers["x-profile-scope"] === "contact";
    return route.fulfill({ json: { membershipId, name: "Guest Example", email: owner ? "guest@example.test" : undefined } });
  });
  await open(page, "delete-legacy");
  await page.getByRole("link", { name: "Access settings" }).click();
  await page.getByRole("button", { name: "Members", exact: true }).click();
  const guest = page.locator(".member-profile").nth(1);
  await expect(guest).toContainText("must open this workspace first");
  confirmed = true;
  await page.getByRole("button", { name: "Simulate guest opening workspace" }).click();
  await expect(guest).toContainText("Guest Example");
  await expect(guest).toContainText("guest@example.test");
  await page.getByRole("button", { name: "Demote deleting owner" }).click();
  await expect(guest).not.toContainText("guest@example.test");
  await expect(guest).toContainText("Guest Example");
  await expect(page.getByLabel("Profile confirmations")).toHaveText("0");
});

test("only opening the team confirms a directly added developer once", async ({ page }) => {
  await page.goto(`${base}?scenario=delete-developer`);
  const count = page.getByLabel("Profile confirmations");
  await expect(page.getByText(/Opening a workspace shares/).first()).toBeVisible();
  await expect(count).toHaveText("0");
  await page.getByRole("button", { name: `Open ${name} workspace` }).click();
  await expect(count).toHaveText("1");
  await page.getByRole("link", { name: "Access settings" }).click();
  await expect(page.getByRole("button", { name: /Share my profile|Refresh profiles/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add member" })).toHaveCount(0);
  await page.getByRole("button", { name: "All workspaces" }).click();
  await page.getByRole("button", { name: `Open ${name} workspace` }).click();
  await expect(page.getByRole("heading", { name: "Team context" })).toBeVisible();
  await expect(count).toHaveText("1");
});

test("the mobile switcher discloses sharing before selecting a team", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}?scenario=delete-developer`);
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.locator("#mobile-team").click();
  await expect(page.getByRole("listbox").getByText(/Opening a workspace shares/)).toBeVisible();
  await expect(page.getByLabel("Profile confirmations")).toHaveText("0");
  await page.getByRole("option").filter({ hasText: name }).click();
  await expect(page.getByLabel("Profile confirmations")).toHaveText("1");
});

test("a team URL alone cannot confirm a direct grant", async ({ page }) => {
  await page.goto(`${base}?scenario=delete-developer&team=synthetic_empty_deletion_team`);
  await expect(page.getByText(/Opening a workspace shares/).first()).toBeVisible();
  await expect(page.getByLabel("Profile confirmations")).toHaveText("0");
  await page.getByRole("button", { name: "Open workspace", exact: true }).click();
  await expect(page.getByLabel("Profile confirmations")).toHaveText("1");
});

test("failed confirmation is visible and does not retry on tab changes", async ({ page }) => {
  await open(page, "delete-developer-error");
  await expect(page.getByText(/could not confirm profile sharing/)).toBeVisible();
  await page.getByRole("link", { name: "Access settings" }).click();
  await expect(page.getByLabel("Profile confirmations")).toHaveText("1");
});

test("team actions belong to Overview and are absent from Access settings", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("button", { name: "Delete empty team" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Leave team" })).toBeDisabled();
  await expect(page.locator(".team-actions")).toHaveAccessibleName("Team actions");
  await page.locator(".team-actions").screenshot({ path: ".impeccable/review/team-delete/overview.png" });
  await page.getByRole("link", { name: "Access settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Team invitations" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Delete empty team|Leave team/ })).toHaveCount(0);
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
});

test("sole owner explicitly reviews retained history, types the exact name and deletes only the bound empty team", async ({ page }) => {
  const external: string[] = [];
  page.on("request", request => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await open(page);
  const dialog = await prepare(page);
  await expect(dialog).toContainText("synthetic_empty_deletion_team");
  await expect(dialog).toContainText("audit-only membership");
  await expect(dialog).toContainText("does not delete other records or stored files, cancel work or stop an external browser");
  await expect(dialog).toContainText("You cannot restore the team through this app");
  await expect(dialog).not.toContainText("this slice");
  await dialog.getByRole("button", { name: "Confirm team deletion", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open Kept workspace workspace" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Team actions" })).toHaveCount(0);
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("1");
  expect(JSON.parse(await page.getByLabel("Last deletion request", { exact: true }).textContent() ?? "{}")).toEqual({ function: "teams:deleteEmpty", args: { teamId: "synthetic_empty_deletion_team", expectedTeamName: name, typedTeamName: name, deletionReviewed: true } });
  expect(external).toEqual([]);
});

for (const role of ["viewer", "developer", "admin"]) test(`${role} has no deletion controls`, async ({ page }) => {
  await open(page, `delete-${role}`);
  await expect(page.getByRole("button", { name: "Leave team", exact: true })).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Delete an empty team", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete empty team", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
});

test("non-empty and unavailable contexts block deletion without losing existing settings", async ({ page }) => {
  for (const scenario of ["delete-blocked", "delete-loading", "delete-query-error"]) {
    await open(page, scenario);
    await expect(page.getByRole("button", { name: "Delete empty team", exact: true })).toBeDisabled();
    await expect(page.getByRole("heading", { name: "Team actions" })).toBeVisible();
    if (scenario === "delete-blocked") {
      const blockers = page.getByRole("list", { name: "Deletion blockers" });
      await expect(blockers.getByRole("listitem")).toHaveCount(7);
      await expect(blockers).toContainText("disabled targets");
      await expect(blockers).toContainText("expired, consumed or revoked");
    } else await expect(page.getByText(scenario === "delete-loading" ? "Checking empty-team eligibility…" : "We couldn’t confirm whether this team can be deleted.", { exact: false })).toBeVisible();
    await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
  }
});

test("name and attestation are exact, edits invalidate review and cancellation discards it without a write", async ({ page }) => {
  await open(page);
  let dialog = await review(page);
  const confirm = dialog.getByRole("button", { name: "Confirm team deletion", exact: true });
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  for (const value of ["empty engineering", " Empty engineering "]) {
    await dialog.getByRole("textbox").fill(value);
    await expect(dialog.getByRole("checkbox")).not.toBeChecked();
    await dialog.getByRole("checkbox").check();
    await expect(confirm).toBeDisabled();
  }
  await dialog.getByRole("textbox").fill(name);
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await dialog.getByRole("checkbox").check();
  await expect(confirm).toBeEnabled();
  await dialog.getByRole("button", { name: "Keep unchanged" }).click();
  await expect(page.getByRole("button", { name: "Delete empty team", exact: true })).toBeFocused();
  dialog = await review(page);
  await expect(dialog.getByRole("textbox")).toHaveValue("");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
});

test("text field and checkbox are keyboard accessible with safe initial focus and both-direction wrapping", async ({ page }) => {
  await open(page);
  const dialog = await review(page), cancel = dialog.getByRole("button", { name: "Keep unchanged" }), textbox = dialog.getByRole("textbox"), checkbox = dialog.getByRole("checkbox"), submit = dialog.getByRole("button", { name: "Confirm team deletion", exact: true });
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Copy team name" })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(textbox).toBeFocused();
  await textbox.fill(name);
  await page.keyboard.press("Tab"); await expect(checkbox).toBeFocused();
  await page.keyboard.press("Space"); await expect(checkbox).toBeChecked();
  await page.keyboard.press("Tab"); await expect(cancel).toBeFocused();
  await page.keyboard.press("Tab"); await expect(submit).toBeFocused();
  await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Copy team name" })).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await expect(submit).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Delete empty team", exact: true })).toBeFocused();
});

test("the deletion team name copies exactly with temporary feedback and resets on reopening", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  await page.clock.install();
  await open(page);
  let dialog = await review(page);
  const copy = dialog.getByRole("button", { name: "Copy team name", exact: true });
  await copy.focus();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(name);
  await expect(copy).toHaveAttribute("data-copied", "true");
  await expect(dialog.getByRole("status")).toHaveText("Team name copied.");
  await expect(dialog.getByRole("textbox")).toHaveValue("");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Confirm team deletion", exact: true })).toBeDisabled();
  await page.clock.fastForward(2000);
  await expect(copy).toHaveAttribute("data-copied", "false");
  await copy.click();
  await expect(copy).toHaveAttribute("data-copied", "true");
  await dialog.getByRole("button", { name: "Keep unchanged" }).click();
  dialog = await review(page);
  await expect(dialog.getByRole("button", { name: "Copy team name" })).toHaveAttribute("data-copied", "false");
  await expect(dialog.locator('[role="status"]')).toBeEmpty();
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
});

test("clipboard failure keeps the deletion name selectable with manual recovery", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("Synthetic clipboard rejection"); } } }));
  await open(page);
  const dialog = await review(page);
  const copy = dialog.getByRole("button", { name: "Copy team name", exact: true });
  await copy.click();
  await expect(dialog.getByRole("status")).toHaveText("Clipboard unavailable. Select the team name and copy it manually.");
  await expect(copy.locator("strong")).toHaveText(name);
  expect(await copy.locator("strong").evaluate(element => getComputedStyle(element).userSelect)).toBe("all");
  await expect(copy).toBeFocused();
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
});

test("pending deletion blocks duplicate confirmation, cancellation, Escape and workspace navigation", async ({ page }) => {
  await open(page, "delete-pending");
  const dialog = await prepare(page);
  await dialog.getByRole("button", { name: "Confirm team deletion", exact: true }).dblclick();
  await expect(dialog.getByRole("button", { name: "Deleting empty team…" })).toBeDisabled();
  await expect(dialog.getByRole("textbox")).toBeDisabled();
  await expect(dialog.getByRole("checkbox")).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Copy team name" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeDisabled();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByRole("button", { name: "All workspaces" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("1");
  await control(page, "Resolve deletion");
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
});

for (const result of ["uncertain", "missing", "denied", "stale", "already"]) test(`${result} deletion result never replays or claims success`, async ({ page }) => {
  await open(page, `delete-${result}`);
  await confirm(page);
  await expect(page.getByRole("alert")).toContainText(result === "denied" ? "Team settings are hidden" : result === "stale" ? "no longer empty" : result === "already" ? "already closed" : "The change was not confirmed");
  await expect(page.getByRole("heading", { name: "Empty team deleted" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Reload workspace", exact: true })).toBeVisible();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("1");
  await expect(page.locator("body")).not.toContainText("Synthetic raw provider deletion details");
});

test("confirmed response hides settings before a delayed active-membership update", async ({ page }) => {
  await open(page, "delete-delayed");
  await confirm(page);
  await expect(page.getByRole("heading", { name: "Empty team deleted" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Team actions" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete empty team", exact: true })).toHaveCount(0);
  await control(page, "Remove deleted team reactively");
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
});

for (const change of ["Rename deletion team", "Add retained run", "Demote deleting owner", "Load deletion context", "Fail deletion context", "Deny deletion roster", "Remove deleted team reactively", "Lose deletion session", "Lose deletion connection"]) test(`review is discarded on ${change}`, async ({ page }) => {
  await open(page);
  await prepare(page);
  await control(page, change);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
  if (change === "Add retained run") await expect(page.getByRole("button", { name: "Delete empty team", exact: true })).toBeDisabled();
  if (change === "Rename deletion team") {
    const dialog = await review(page);
    await expect(dialog).toContainText("Renamed empty team");
    await expect(dialog.getByRole("textbox")).toHaveValue("");
    await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  }
});

for (const change of ["Demote deleting owner", "Deny deletion roster", "Lose deletion session", "Lose deletion connection", "Remove deleted team reactively"]) test(`late deletion cannot restore context after ${change}`, async ({ page }) => {
  await open(page, "delete-pending");
  await confirm(page);
  await control(page, change);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await control(page, "Resolve deletion");
  await expect(page.getByLabel("Settled deletion requests", { exact: true })).toHaveText("1");
  await expect(page.getByRole("heading", { name: "Empty team deleted" })).toHaveCount(0);
  await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("1");
});

test("empty deletion confirmation fits both themes and four widths without redesign", async ({ page }) => {
  test.setTimeout(90000);
  await mkdir(".impeccable/review/team-delete", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      const dialog = await prepare(page);
      await page.evaluate(() => document.fonts.ready);
      await expect(dialog.getByRole("button", { name: "Confirm team deletion", exact: true })).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.screenshot({ path: `.impeccable/review/team-delete/confirm-${theme}-${width}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Delete empty team", exact: true })).toBeFocused();
    }
  }
  expect(errors).toEqual([]);
});

test("deletion review separates wrapped attestation text and actions on short screens with a maximum-length name", async ({ page }) => {
  test.setTimeout(90000);
  const longName = "Engineering".repeat(7) + " UI";
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 568 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(viewport);
      await page.goto(`${base}?scenario=delete-long-name`);
      await page.getByRole("button", { name: `Open ${longName} workspace` }).click();
      const dialog = await review(page);
      await page.evaluate(() => document.fonts.ready);
      const layout = await dialog.evaluate(element => {
        const label = element.querySelector<HTMLLabelElement>(".attestation")!;
        const checkbox = label.querySelector("input")!;
        const text = document.createRange();
        text.selectNodeContents(label);
        text.setStartAfter(checkbox);
        const box = checkbox.getBoundingClientRect();
        const words = Array.from(text.getClientRects()).filter(rect => rect.width > 0);
        const labelBox = label.getBoundingClientRect();
        const actions = element.querySelector(".form-actions")!.getBoundingClientRect();
        return {
          textGap: Math.min(...words.map(rect => rect.left)) - box.right,
          actionGap: actions.top - labelBox.bottom,
          checkboxWidth: box.width,
          overflow: element.scrollWidth > element.clientWidth,
          top: element.getBoundingClientRect().top,
          bottom: element.getBoundingClientRect().bottom,
        };
      });
      expect(layout.textGap).toBeGreaterThanOrEqual(8);
      expect(layout.actionGap).toBeGreaterThanOrEqual(16);
      expect(layout.checkboxWidth).toBe(20);
      expect(layout.overflow).toBe(false);
      expect(layout.top).toBeGreaterThanOrEqual(15);
      expect(layout.bottom).toBeLessThanOrEqual(viewport.height - 15);
      const submit = dialog.getByRole("button", { name: "Confirm team deletion", exact: true });
      await expect(submit).toBeDisabled();
      await dialog.getByRole("textbox").fill(longName);
      await dialog.getByRole("checkbox").check();
      await expect(submit).toBeEnabled();
      const cancel = dialog.getByRole("button", { name: "Keep unchanged" });
      await cancel.scrollIntoViewIfNeeded();
      await expect(cancel).toBeInViewport();
      await expect(submit).toBeInViewport();
      await page.screenshot({ path: `.impeccable/review/team-delete/long-${theme}-${viewport.width}.png` });
      await cancel.click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByLabel("Deletion requests", { exact: true })).toHaveText("0");
    }
  }
  expect(errors).toEqual([]);
});
