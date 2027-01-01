import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
async function open(page: Page, section: "Access settings" | "Approved targets", scenario = "settings") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  await navigate(page, section);
}
async function navigate(page: Page, section: "Access settings" | "Approved targets") {
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: section, exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
}
async function select(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
async function fillTarget(page: Page, origin = "https://new.reprorelay.dev/") {
  await page.getByRole("button", { name: "Register target", exact: true }).click();
  await page.getByRole("textbox", { name: "Target name", exact: true }).fill("  Synthetic new target  ");
  await page.getByRole("textbox", { name: "Application origin", exact: true }).fill(origin);
}

test("owners can distinguish duplicate names before confirming a removal", async ({ page }) => {
  await open(page, "Access settings", "settings-duplicates");
  await expect(page.getByRole("button", { name: "Remove Sam Example (Member 1)" })).toBeDisabled();
  await page.getByRole("button", { name: "Remove Sam Example (Member 2)" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Sam Example (Member 2)");
  await expect(dialog).toContainText("sam1@example.test");
  await expect(dialog).not.toContainText(/user_|sam0@example.test/);
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Settings requests")).toHaveText("0");
});

test("owner adds a known user with deliberate role choice, while invalid and existing IDs stay local", async ({ page }) => {
  await open(page, "Access settings");
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  const subject = page.getByRole("textbox", { name: "WorkOS user ID", exact: true });
  await expect(subject).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Role for new member" })).toContainText("Viewer");
  await subject.fill("not-a-user");
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(page.getByRole("alert")).toContainText("known WorkOS user ID");
  await expect(page.getByLabel("Settings requests")).toHaveText("0");
  await subject.fill("user_known");
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(page.getByRole("alert")).toContainText("already has access");
  await subject.fill("  user_newPerson  ");
  await select(page, "Role for new member", "Admin");
  await expect(page.locator("#new-role-description")).toContainText("Cannot manage membership");
  await page.getByRole("button", { name: "Grant access" }).click();
  const roster = page.getByRole("list", { name: "Team members" });
  await expect(roster.getByRole("listitem").filter({ hasText: "Member 3" })).toContainText("admin");
  await expect(roster).not.toContainText("user_newPerson");
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  await page.getByText("Check existing member IDs").click();
  await expect(page.getByRole("button", { name: "Copy user ID: user_newPerson" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Team member added." })).toBeVisible();
  await expect(page.getByLabel("Settings requests")).toHaveText("1");
});

test("role and removal changes require review, safe cancellation returns focus, and the last owner is protected", async ({ page }) => {
  await open(page, "Access settings");
  await expect(page.getByRole("combobox", { name: "Role for Member 1", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove Member 1", exact: true })).toBeDisabled();
  await select(page, "Role for Member 2", "Viewer");
  const review = page.getByRole("button", { name: "Review role for Member 2" });
  await review.click();
  let dialog = page.getByRole("dialog", { name: "Change member role?" });
  await expect(dialog).toContainText("developer to viewer");
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(review).toBeFocused();
  await expect(page.getByLabel("Settings requests")).toHaveText("0");
  await review.click();
  await dialog.getByRole("button", { name: "Confirm role change" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Member role updated." })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "Member 2" });
  await expect(row.getByRole("combobox")).toContainText("Viewer");
  await page.getByRole("button", { name: "Remove Member 2", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Remove team access?" });
  await expect(dialog).toContainText("lose access");
  await expect(dialog).toContainText("Member 2");
  await expect(dialog).not.toContainText("user_known");
  await dialog.getByRole("button", { name: "Remove access", exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByLabel("Settings requests")).toHaveText("2");
});

test("own role changes and own removal warn explicitly and clear obsolete access", async ({ page }) => {
  await open(page, "Access settings", "settings-coowners");
  await select(page, "Role for Member 1", "Viewer");
  await page.getByRole("button", { name: "Review role for Member 1" }).click();
  await expect(page.getByRole("dialog")).toContainText("You are changing your own access");
  await page.getByRole("button", { name: "Confirm role change" }).click();
  await expect(page.getByText("Ask an owner to change access.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add member", exact: true })).toHaveCount(0);
  await expect(page.locator("#desktop-team")).toBeEnabled();
  await open(page, "Access settings", "settings-coowners");
  await page.getByRole("button", { name: "Remove Member 1", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("This team will disappear");
  await page.getByRole("button", { name: "Remove access", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Team members" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Access settings", exact: true })).toHaveCount(0);
});

test("stale last-owner denial remains actionable without exposing provider details", async ({ page }) => {
  await open(page, "Access settings", "settings-last-owner");
  await select(page, "Role for Member 1", "Admin");
  await page.getByRole("button", { name: "Review role for Member 1" }).click();
  await page.getByRole("button", { name: "Confirm role change" }).click();
  await expect(page.getByRole("alert")).toContainText("Keep at least one owner");
  await expect(page.getByRole("combobox", { name: "Role for Member 1", exact: true })).toContainText("Admin");
  await expect(page.getByRole("listitem").filter({ hasText: "Member 1" }).locator(".role-label")).toHaveText("owner");
  await expect(page.locator("#desktop-team")).toBeEnabled();
});

test("existing role, removal and target confirmations still wrap focus both ways and cancel without writes", async ({ page }) => {
  for (const kind of ["role", "removal", "target"] as const) {
    await open(page, kind === "target" ? "Approved targets" : "Access settings");
    if (kind === "role") await select(page, "Role for Member 2", "Viewer");
    const trigger = page.getByRole("button", { name: kind === "role" ? "Review role for Member 2" : kind === "removal" ? "Remove Member 2" : "Disable Synthetic checkout", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    const cancel = dialog.getByRole("button", { name: "Keep unchanged", exact: true });
    const confirm = dialog.getByRole("button", { name: kind === "role" ? "Confirm role change" : kind === "removal" ? "Remove access" : "Disable target", exact: true });
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(confirm).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(confirm).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.getByLabel("Settings requests", { exact: true })).toHaveText("0");
  }
});

test("nonowners cannot manage access and only admins or owners see target controls", async ({ page }) => {
  for (const role of ["admin", "developer", "viewer"]) {
    await open(page, "Access settings", `settings-${role}`);
    await expect(page.getByRole("list", { name: "Team members" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Add member|Review role|Remove Member|Copy user ID/ })).toHaveCount(0);
    await expect(page.locator("#access-settings").locator("..")).not.toContainText(/user_|WorkOS|Convex/);
    await navigate(page, "Approved targets");
    await expect(page.getByRole("button", { name: "Register target", exact: true })).toHaveCount(role === "admin" ? 1 : 0);
    await expect(page.getByRole("button", { name: "Disable Synthetic checkout", exact: true })).toHaveCount(role === "admin" ? 1 : 0);
  }
});

test("registration validates public origins and explicit attestation without contacting any target", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await open(page, "Approved targets", "settings-admin");
  await fillTarget(page, "http://127.0.0.1:3000/path");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await page.getByRole("button", { name: "Register authorized target" }).click();
  await expect(page.locator("#target-origin-error")).toContainText("exact public HTTPS origin");
  await expect(page.locator("#target-attestation-error")).toContainText("authorization");
  await expect(page.getByLabel("Settings requests")).toHaveText("0");
  const origin = page.getByRole("textbox", { name: "Application origin" });
  for (const value of ["https://fixture.reprorelay.dev/a", "https://fixture.reprorelay.dev?x=1", "https://localhost", "https://fixture.reprorelay.dev/"]) {
    await origin.fill(value);
    await page.getByRole("button", { name: "Register authorized target" }).click();
    await expect(page.locator("#target-origin-error")).toBeVisible();
  }
  await origin.fill("https://new.reprorelay.dev/");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Register authorized target" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Synthetic new target" });
  await expect(row).toContainText("https://new.reprorelay.dev");
  await expect(row).toContainText("Enabled");
  await expect(page.getByLabel("Settings requests")).toHaveText("1");
  expect(external).toEqual([]);
});

test("target toggles are reviewed, explicit, and distinguish disabling from terminating execution", async ({ page }) => {
  await open(page, "Approved targets");
  await page.getByRole("button", { name: "Disable Synthetic checkout" }).click();
  await expect(page.getByRole("dialog")).toContainText("Existing browser sessions are not automatically stopped");
  await page.getByRole("button", { name: "Keep unchanged" }).click();
  await expect(page.getByLabel("Settings requests")).toHaveText("0");
  await expect(page.getByRole("button", { name: "Disable Synthetic checkout" })).toBeFocused();
  await page.getByRole("button", { name: "Disable Synthetic checkout" }).click();
  await page.getByRole("button", { name: "Disable target", exact: true }).click();
  await expect(page.locator(".target-status")).toHaveText("Disabled");
  await page.getByRole("button", { name: "Enable Synthetic checkout" }).click();
  await expect(page.getByRole("dialog")).toContainText("previously approved queued runs may be picked up again");
  await page.getByRole("button", { name: "Enable target", exact: true }).click();
  await expect(page.locator(".target-status")).toHaveText("Enabled");
  await expect(page.getByLabel("Settings requests")).toHaveText("2");
});

test("pending settings writes prevent duplicate submission, team switching, back and section changes", async ({ page }) => {
  await open(page, "Access settings", "settings-pending");
  await page.getByRole("button", { name: "Add member" }).click();
  await page.getByRole("textbox", { name: "WorkOS user ID" }).fill("user_new");
  await page.getByRole("button", { name: "Grant access" }).dblclick();
  await expect(page.getByRole("button", { name: "Adding member…" })).toBeDisabled();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await expect(page.getByRole("button", { name: "All workspaces" })).toBeDisabled();
  const targetsLink = page.locator(".desktop-navigation").getByRole("link", { name: "Approved targets" });
  await expect(targetsLink).toHaveAttribute("aria-disabled", "true");
  await targetsLink.focus();
  await targetsLink.press("Enter");
  await expect(page.getByRole("heading", { name: "Access settings", exact: true })).toBeVisible();
  await expect(page.getByLabel("Settings requests")).toHaveText("1");
  await page.getByRole("button", { name: "Resolve settings change" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Team member added." })).toBeVisible();
  await expect(page.locator("#desktop-team")).toBeEnabled();
});

test("unknown mutation results require reconciliation and denied results hide records", async ({ page }) => {
  for (const scenario of ["settings-failed", "settings-denied"]) {
    await open(page, "Access settings", scenario);
    await page.getByRole("button", { name: "Remove Member 2", exact: true }).click();
    await page.getByRole("button", { name: "Remove access", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(scenario === "settings-failed" ? "The change was not confirmed" : "Team settings are hidden");
    await expect(page.getByRole("link", { name: "Reload workspace" })).toBeVisible();
    await expect(page.locator("#desktop-team")).toBeDisabled();
    await expect(page.getByLabel("Settings requests")).toHaveText("1");
    await expect(page.locator("body")).not.toContainText("raw provider payload");
    if (scenario === "settings-denied") await expect(page.getByRole("list", { name: "Team members" })).toHaveCount(0);
    else await expect(page.getByRole("button", { name: "Remove Member 2", exact: true })).toBeDisabled();
  }
});

test("team switches, role changes, membership removal and session loss discard old settings and forms", async ({ page }) => {
  await open(page, "Access settings");
  await page.getByRole("button", { name: "Add member" }).click();
  await page.getByRole("textbox", { name: "WorkOS user ID" }).fill("user_unsaved");
  await page.locator("#desktop-team").click();
  await page.getByRole("option").filter({ hasText: "Checkout engineering" }).click();
  await expect(page.getByRole("textbox", { name: "WorkOS user ID" })).toHaveCount(0);
  await navigate(page, "Access settings");
  await expect(page.getByText("user_unsaved", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Simulate session loss" }).click();
  await expect(page.getByRole("list", { name: "Team members" })).toHaveCount(0);
  await open(page, "Approved targets");
  await fillTarget(page);
  await page.getByRole("button", { name: "Simulate role demotion" }).click();
  await expect(page.getByRole("textbox", { name: "Target name" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Register target", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove all memberships" }).click();
  await expect(page.getByRole("list", { name: "Team targets" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Approved targets", exact: true })).toHaveCount(0);
});

test("loading and empty settings do not fabricate records or offer premature write controls", async ({ page }) => {
  await open(page, "Access settings", "settings-loading");
  await expect(page.getByRole("status").filter({ hasText: "Loading team access" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add member" })).toHaveCount(0);
  await navigate(page, "Approved targets");
  await expect(page.getByRole("status").filter({ hasText: "Loading approved targets" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Register target" })).toHaveCount(0);
  await open(page, "Approved targets", "settings-empty");
  await expect(page.getByRole("heading", { name: "No approved targets yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Register target" })).toBeVisible();
});

test("duplicate-origin backend errors are sanitized and preserve the explicit form for correction", async ({ page }) => {
  await open(page, "Approved targets", "settings-duplicate");
  await fillTarget(page);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Register authorized target" }).click();
  await expect(page.getByRole("alert")).toContainText("already registered");
  await expect(page.getByRole("button", { name: "Register authorized target" })).toBeEnabled();
  await expect(page.getByLabel("Settings requests")).toHaveText("1");
});

test("a late response after role loss cannot restore the old form, status, or navigation lock", async ({ page }) => {
  await open(page, "Access settings", "settings-pending");
  await page.getByRole("button", { name: "Add member" }).click();
  await page.getByRole("textbox", { name: "WorkOS user ID" }).fill("user_pending");
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(page.getByRole("button", { name: "Adding member…" })).toBeDisabled();
  await page.getByRole("button", { name: "Simulate role demotion" }).click();
  await expect(page.getByRole("textbox", { name: "WorkOS user ID" })).toHaveCount(0);
  await page.getByRole("button", { name: "Resolve settings change" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Team member added." })).toHaveCount(0);
  await expect(page.locator("#desktop-team")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Add member" })).toHaveCount(0);
});

test("target registration blocks pending repeats and uncertain saves require inspection before retrying", async ({ page }) => {
  for (const scenario of ["settings-pending", "settings-failed"]) {
    await open(page, "Approved targets", scenario);
    await fillTarget(page);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Register authorized target" }).click();
    if (scenario === "settings-pending") {
      await expect(page.getByRole("button", { name: "Registering target…" })).toBeDisabled();
      await expect(page.getByRole("checkbox")).toBeDisabled();
      await expect(page.locator("#desktop-team")).toBeDisabled();
      await page.getByRole("button", { name: "Resolve settings change" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Authorized target registered" })).toBeVisible();
    } else {
      await expect(page.getByRole("alert")).toContainText("may have been saved");
      await expect(page.getByRole("button", { name: "Register authorized target" })).toBeDisabled();
      await expect(page.getByRole("link", { name: "Reload workspace" })).toBeVisible();
      await expect(page.locator("body")).not.toContainText("raw provider payload");
    }
    await expect(page.getByLabel("Settings requests")).toHaveText("1");
  }
});

test("settings render and remain keyboard-usable in both themes at desktop, tablet, mobile and 320px", async ({ page }) => {
  test.setTimeout(90000);
  await mkdir(".impeccable/review/settings", { recursive: true });
  const errors: string[] = [];
  const contrastResults: { theme: string; foreground: string; background: string; ratio: number }[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "Access settings", "settings-long");
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `.impeccable/review/settings/access-${theme}-${width}.png`, fullPage: true });
      await page.getByRole("button", { name: "Add member" }).click();
      await expect(page.getByRole("textbox", { name: "WorkOS user ID" })).toBeFocused();
      await page.getByRole("textbox", { name: "WorkOS user ID" }).press("Tab");
      const dropdown = page.getByRole("combobox", { name: "Role for new member" });
      await expect(dropdown).toBeFocused();
      await dropdown.press("Enter");
      await expect(page.getByRole("option", { name: "Viewer", exact: true })).toBeFocused();
      await page.keyboard.press("Home");
      await expect(page.getByRole("option", { name: "Owner", exact: true })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(dropdown).toContainText("Owner");
      await navigate(page, "Approved targets");
      await fillTarget(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `.impeccable/review/settings/targets-${theme}-${width}.png`, fullPage: true });
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("button", { name: "Disable Synthetic checkout" }).click();
      const dialog = page.getByRole("dialog", { name: "Disable this target?" });
      await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(dialog.getByRole("button", { name: "Disable target", exact: true })).toBeFocused();
      await page.screenshot({ path: `.impeccable/review/settings/confirm-${theme}-${width}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Disable Synthetic checkout" })).toBeFocused();
      if (width === 1440) {
        const pairs = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          const light = (token: string) => {
            const hex = style.getPropertyValue(`--${token}`).trim().slice(1);
            const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
            return r * .2126 + g * .7152 + b * .0722;
          };
          return [["ink", "surface"], ["ink-secondary", "surface"], ["ink-secondary", "surface-subtle"], ["danger", "surface"], ["danger", "danger-soft"], ["success", "surface"], ["information", "information-soft"]].map(([foreground, background]) => {
            const a = light(foreground), b = light(background);
            return { foreground, background, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
          });
        });
        contrastResults.push(...pairs.map((pair) => ({ theme, ...pair })));
      }
    }
  }
  expect(errors).toEqual([]);
  for (const pair of contrastResults) expect(pair.ratio, `${pair.theme}: ${pair.foreground} on ${pair.background}`).toBeGreaterThanOrEqual(4.5);
  await writeFile(".impeccable/review/settings/metrics.json", JSON.stringify({ source: "Synthetic settings fixture, not live accounts", widths: [1440, 1024, 390, 320], themes: ["light", "dark"], contrastResults, pageErrors: errors }, null, 2));
});
