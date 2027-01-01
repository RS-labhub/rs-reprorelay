import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const choose = async (page: Page, value = "synthetic_team_checkout_001") => {
  await page.locator("#desktop-team").click();
  await page.getByRole("option").filter({ hasText: value === "synthetic_team_platform_002" ? "Platform reliability" : "Checkout engineering" }).click();
};

test("the account link keeps the name, shows a Settings tooltip and a right-hand arrow", async ({ page }) => {
  await page.goto(`${base}?scenario=ready`);
  const link = page.locator(".desktop-navigation .account-link");
  await expect(link).toHaveAttribute("href", "/account");
  await expect(link.locator(".account-name")).toBeVisible();
  await link.hover();
  const label = link.getByText("Settings", { exact: true });
  await expect(label).toBeVisible();
  await expect(link.locator(".account-name")).toBeVisible();
  await expect(link.locator(".account-name")).toHaveCSS("text-decoration-line", "underline");
  const text = (await link.locator(".account-name").boundingBox())!;
  const arrow = (await link.locator("svg").boundingBox())!;
  expect(arrow.x + arrow.width / 2).toBeGreaterThan(text.x + text.width);
  await page.mouse.move(0, 0);
  await page.keyboard.press("Tab");
  await link.focus();
  await expect(label).toBeVisible();
});

test("personal settings share the responsive workspace shell", async ({ page }) => {
  await page.goto(`${base}?scenario=personal-settings`);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 760 });
    for (const name of ["Profile", "Security", "Sessions"]) {
      const panel = page.getByRole("region", { name });
      await expect(panel).toContainText(`Synthetic ${name} panel`);
      await expect(panel.getByRole("heading", { name })).toBeVisible();
      expect((await panel.boundingBox())!.width).toBe((await page.locator(".workspace-heading").boundingBox())!.width);
    }
    await expect(page.getByRole("link", {name:"All workspaces", exact:true})).toHaveAttribute("href", "/app");
    if (width < 768) await page.getByRole("button", { name: "Navigation" }).click();
    await expect(page.getByRole("link", {name:"Reports"})).toBeVisible();
    await expect(page.getByRole("link", {name:/Account settings for/})).toHaveAttribute("href", "/account?team=synthetic_team_checkout_001");
    await expect(page.getByRole("button", {name:"Sign out"})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole("button", {name:/Switch to .* theme/}).click();
  }
});

test("the real application route never serves member content to anonymous users", async ({ request, page }) => {
  const response = await request.get("http://127.0.0.1:3101/app", { maxRedirects: 0 });
  const body = await response.text();
  if (response.status() === 200) {
    // Next.js may flush its shell before the async server component redirects.
    expect(body).toMatch(/<meta[^>]+http-equiv="refresh"[^>]+content="[01];url=\/sign-in"/);
    await page.goto("http://127.0.0.1:3101/app");
    await expect(page).toHaveURL("http://127.0.0.1:3101/sign-in");
  } else expect([302, 303, 307, 401, 503]).toContain(response.status());
  expect(body).not.toContain("Team context");
});

test("the shipped shell switches membership context, shows full IDs, and resets clipboard feedback", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Choose your team" })).toBeVisible();
  await choose(page);
  await expect(page.getByRole("heading", { name: "Checkout engineering", exact: true })).toBeVisible();
  await expect(page.getByText("synthetic_team_checkout_001", { exact: true })).toBeVisible();
  await expect(page.getByRole("row", { name: /Manage team access/ })).toContainText("Not granted");
  await page.getByRole("button", { name: "Copy team ID", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Team ID copied." })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("synthetic_team_checkout_001");
  await choose(page, "synthetic_team_platform_002");
  await expect(page.getByRole("heading", { name: "Platform reliability", exact: true })).toBeVisible();
  await expect(page.getByText("synthetic_team_checkout_001", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Team ID copied.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Manage team access/ })).toContainText("Allowed");
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('400 13px "Commit Mono"') && document.fonts.check('600 18px "Hanken Grotesk"'))).toBe(true);
  expect(await page.locator("h1").evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Hanken Grotesk");
  expect(await page.locator("code").first().evaluate((element) => getComputedStyle(element).fontFamily)).toContain("Commit Mono");
  expect(external).toEqual([]);
  await expect(page.getByRole("link", { name: /Reports|Targets|Access settings|Evidence/ })).toHaveCount(0);
});

test("overview guidance and permissions follow the current team role", async ({ page }) => {
  for (const [role, guidance] of [
    ["owner", "Invite people to your team"],
    ["admin", "Set up an app in Approved targets"],
    ["developer", "Open Reports to describe a bug"],
    ["viewer", "Browse bugs in Reports"],
  ] as const) {
    await page.goto(`${base}?scenario=settings-${role}`);
    await choose(page, "synthetic_team_platform_002");
    await expect(page.locator(".page-header")).toContainText(guidance);
    await expect(page.locator(".team-details .role-badge")).toHaveText(role);
    await expect(page.locator("main")).not.toContainText(/Convex|database membership|operator approval/i);
    await expect(page.getByText(/Sharing it won’t give anyone access/)).toBeVisible();
    const manager = role === "admin" || role === "owner";
    for (const [label, allowed] of [["Report bugs", role !== "viewer"], ["Execute runs", role !== "viewer"], ["Approve runs", manager], ["Manage targets", manager], ["Manage team access", role === "owner"]] as const) {
      await expect(page.getByRole("row", { name: new RegExp(label) }).getByRole("cell").first()).toHaveText(allowed ? "Allowed" : "Not granted");
    }
    await expect(page.getByText("You can’t approve your own request.")).toBeVisible();
    await expect(page.getByText(/Only owners can invite people/)).toBeVisible();
  }
  await page.goto(`${base}?scenario=settings-owner`);
  await choose(page, "synthetic_team_platform_002");
  await page.getByRole("button", { name: "Simulate role demotion" }).click();
  await expect(page.locator(".page-header")).toContainText("Browse bugs in Reports");
  await expect(page.getByRole("button", { name: "Invite people" })).toHaveCount(0);
});

test("copying a team ID changes only the icon for at most two seconds", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} } }));
  await page.goto(base);
  await choose(page);
  const button = page.getByRole("button", { name: "Copy team ID" });
  const size = await button.boundingBox();
  await button.click();
  await expect(button).toHaveAttribute("data-copied", "true");
  await expect(page.getByText("Team ID copied.")).toHaveClass("sr-only");
  expect(await button.boundingBox()).toEqual(size);
  await page.clock.fastForward(2000);
  await expect(button).toHaveAttribute("data-copied", "false");
});

test("clipboard denial keeps the team ID selectable and gives a manual alternative", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("Denied"); } } }));
  await page.goto(base);
  await choose(page);
  await page.getByRole("button", { name: "Copy team ID", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Clipboard unavailable" })).toBeVisible();
  await expect(page.locator(".technical-value")).toHaveText("synthetic_team_checkout_001");
  await expect(page.getByRole("button", { name: "Copy team ID", exact: true })).toBeFocused();
});

test("team creation validates, trims names, confirms ownership, and restores focus", async ({ page }) => {
  await page.goto(`${base}?scenario=empty`);
  await expect(page.getByRole("heading", { name: "No teams yet" })).toBeVisible();
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  const name = page.getByRole("textbox", { name: "Team name", exact: true });
  await expect(name).toBeFocused();
  await name.fill("   ");
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Enter a team name");
  await expect(page.getByLabel("Create requests")).toHaveText("0");
  await name.fill("  New developer team  ");
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await expect(page.getByRole("heading", { name: "New developer team", exact: true })).toBeFocused();
  await expect(page.locator(".role-badge")).toHaveText("owner");
  await expect(page.getByLabel("Create requests")).toHaveText("1");
});

test("pending creation blocks duplicate submission and uncertain failure does not offer a mutation replay", async ({ page }) => {
  await page.goto(`${base}?scenario=create-pending`);
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await page.getByRole("textbox", { name: "Team name", exact: true }).fill("Developer tools");
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await expect(page.getByRole("button", { name: "Creating team…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeDisabled();
  await expect(page.locator("#desktop-team")).toBeDisabled();
  await page.locator(".desktop-navigation").getByRole("link", { name: "Workspaces", exact: true }).dispatchEvent("click");
  await expect(page.getByRole("button", { name: "Creating team…" })).toBeDisabled();
  await expect(page.getByLabel("Create requests")).toHaveText("1");
  await page.getByRole("button", { name: "Resolve creation" }).click();
  await expect(page.getByRole("heading", { name: "Developer tools", exact: true })).toBeVisible();
  await page.goto(`${base}?scenario=create-failed`);
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await page.getByRole("textbox", { name: "Team name", exact: true }).fill("Unconfirmed team");
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Team creation was not confirmed");
  await expect(page.getByRole("button", { name: "Check team list before retrying" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "All workspaces", exact: true })).toBeDisabled();
  await page.locator(".desktop-navigation").getByRole("link", { name: "Workspaces", exact: true }).dispatchEvent("click");
  await expect(page.getByRole("alert")).toContainText("Team creation was not confirmed");
  await expect(page.getByRole("link", { name: "Reload workspace" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("raw provider payload");
});

test("revoked membership and session loss remove prior team context", async ({ page }) => {
  await page.goto(base);
  await choose(page);
  await page.getByRole("button", { name: "Simulate membership removal" }).click();
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
  await expect(page.getByText("synthetic_team_checkout_001", { exact: true })).toHaveCount(0);
  await choose(page, "synthetic_team_platform_002");
  await page.getByRole("button", { name: "Simulate session loss" }).click();
  await expect(page.getByRole("heading", { name: "Your session needs attention" })).toBeVisible();
  await expect(page.getByText("synthetic_team_platform_002", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create team", exact: true })).toHaveCount(0);
});

test("sidebar navigation and the back control return to the workspace list without stale details", async ({ page }) => {
  await page.goto(base);
  await choose(page);
  await page.getByRole("button", { name: "All workspaces", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose your team" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Team workspace", exact: true })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Team context", exact: true })).toHaveCount(0);
  await expect(page.locator("#desktop-team")).toContainText("Choose a team");
  await page.getByRole("button", { name: "Open Checkout engineering workspace" }).click();
  await page.getByRole("button", { name: "Copy team ID", exact: true }).click();
  await page.locator(".desktop-navigation .brand").click();
  await expect(page.getByRole("heading", { name: "Choose your team" })).toBeVisible();
  await expect(page.getByText("Team ID copied.", { exact: true })).toHaveCount(0);
  await choose(page, "synthetic_team_platform_002");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
  await drawer.locator(".brand").click();
  await expect(drawer).not.toBeVisible();
  await expect(page.getByRole("heading", { name: "Choose your team" })).toBeVisible();
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  await page.getByRole("button", { name: "All workspaces", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose your team" })).toBeVisible();
});

test("the selected membership role sits beside the account name and clears with its team context", async ({ page }) => {
  await page.goto(`${base}?scenario=long-account`);
  const account = page.locator(".desktop-navigation .account-identity");
  await expect(account.locator(".account-role")).toHaveCount(0);
  await choose(page);
  await expect(account.getByLabel("Role in Checkout engineering: developer")).toHaveText("developer");
  const name = account.locator(".account-name");
  const role = account.locator(".account-role");
  const nameBox = (await name.boundingBox())!;
  const roleBox = (await role.boundingBox())!;
  expect(roleBox.x).toBeGreaterThan(nameBox.x + nameBox.width);
  expect(Math.abs(roleBox.y - nameBox.y)).toBeLessThanOrEqual(2);
  await expect(name).toHaveText("Alexandria Dominique Morgan Rivera-Williams");
  await choose(page, "synthetic_team_platform_002");
  await expect(account.getByLabel("Role in Platform reliability: owner")).toHaveText("owner");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel("Role in Platform reliability: owner")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "All workspaces", exact: true }).click();
  await expect(account.locator(".account-role")).toHaveCount(0);
  await choose(page);
  await page.getByRole("button", { name: "Simulate membership removal" }).click();
  await expect(account.locator(".account-role")).toHaveCount(0);
  await choose(page, "synthetic_team_platform_002");
  await page.getByRole("button", { name: "Simulate session loss" }).click();
  await expect(account.locator(".account-role")).toHaveCount(0);
});

test("account identity uses a left name column and a right-aligned role column", async ({ page }) => {
  await mkdir(".impeccable/review", { recursive: true });
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scenario of ["ready", "long-account"]) {
      await page.goto(`${base}?scenario=${scenario}`);
      await page.getByRole("button", { name: "Open Checkout engineering workspace" }).click();
      if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
      const navigation = page.locator(width < 768 ? ".navigation-drawer" : ".desktop-navigation");
      const account = navigation.locator(".account-identity");
      const role = account.locator(".account-role");
      await expect(role).toHaveText("developer");
      await expect(role).toHaveCSS("text-align", "right");
      for (let theme = 0; theme < 2; theme++) {
        await expect(navigation.locator(".brand")).toHaveCSS("font-size", "21px");
        await expect(navigation.locator(".account-area")).toHaveCSS("margin-top", "12px");
        await expect(navigation.locator(".theme-toggle")).toHaveText(/^(Light|Dark)$/);
        await expect(navigation.locator(".theme-toggle")).toHaveCSS("font-size", "14px");
        await expect(navigation.getByRole("button", { name: "Sign out" })).toHaveCSS("font-size", "14px");
        const accountBox = (await account.boundingBox())!;
        const roleBox = (await role.boundingBox())!;
        const nameBox = (await account.locator(".account-name").boundingBox())!;
        expect(Math.abs(roleBox.x + roleBox.width - accountBox.x - accountBox.width)).toBeLessThanOrEqual(1);
        const pictureBox = (await account.locator(".doodle-picture").boundingBox())!;
        expect(pictureBox.x).toBe(accountBox.x);
        expect(pictureBox.width).toBe(32);
        expect(nameBox.x).toBeGreaterThanOrEqual(pictureBox.x + pictureBox.width + 4);
        expect(nameBox.x + nameBox.width).toBeLessThan(roleBox.x);
        expect(Math.abs(roleBox.y - nameBox.y)).toBeLessThanOrEqual(2);
        await navigation.getByRole("button", { name: /Switch to (light|dark) theme/ }).click();
      }
      if (scenario === "ready" && (width === 1440 || width === 320)) await page.screenshot({ path: `.impeccable/review/account-columns-${width}.png` });
    }
  }
});

test("viewer permissions and loading, failure, and disconnected states are honest", async ({ page }) => {
  await page.goto(`${base}?scenario=viewer`);
  await choose(page);
  await expect(page.getByRole("row", { name: /Report bugs/ })).toContainText("Not granted");
  await expect(page.getByRole("row", { name: /Execute runs/ })).toContainText("Not granted");
  await expect(page.getByRole("row", { name: /Read team records/ })).toContainText("Allowed");
  for (const [scenario, title] of [["loading", "Loading your workspace"], ["error", "Team data could not be loaded"], ["offline", "Workspace connection unavailable"]]) {
    await page.goto(`${base}?scenario=${scenario}`);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("synthetic_team_checkout_001", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create team", exact: true })).toHaveCount(0);
  }
});

test("keyboard navigation, mobile drawer focus, long names, and reduced motion remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base);
  await expect(page.getByRole("button", { name: "Create team", exact: true })).toHaveCSS("transition-duration", "0s");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to workspace" })).toBeFocused();
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Navigation", exact: true });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("button", { name: "Close navigation" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: /Switch to (light|dark) theme/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Close navigation" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Navigation", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Load long team" }).click();
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Current team" }).click();
  await dialog.getByRole("option").click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".technical-value")).toContainText("synthetic_long_");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Copy team ID", exact: true })).toHaveCSS("min-height", "44px");
  await expect(page.getByRole("button", { name: "Copy team ID", exact: true })).toHaveCSS("transition-duration", "0s");
});

test("shared dropdown supports keyboard selection, typeahead, Escape, and outside dismissal", async ({ page }) => {
  await page.goto(base);
  const trigger = page.locator("#desktop-team");
  await trigger.focus();
  await trigger.press("ArrowDown");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("p");
  await expect(page.getByRole("option").filter({ hasText: "Platform reliability" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("heading", { name: "Platform reliability", exact: true })).toBeVisible();
  await trigger.press("Space");
  await expect(page.getByRole("option").filter({ hasText: "Platform reliability" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await page.mouse.click(900, 100);
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(trigger).toContainText("Platform reliability");
});

test("the shared form dropdown preserves labeling, disabled choices, and deliberate selection", async ({ page }) => {
  await page.goto(`${base}?scenario=dropdown`);
  const trigger = page.getByRole("combobox", { name: "Sample role" });
  await expect(trigger).toHaveAttribute("aria-describedby", "sample-role-hint");
  await expect(trigger).toHaveAttribute("aria-invalid", "true");
  await expect(trigger).toContainText("Choose a role");
  await trigger.press("Enter");
  await expect(page.getByRole("option", { name: /Admin/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("option", { name: "Developer", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("option", { name: "Viewer", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger).toContainText("Viewer");
  await expect(page.getByLabel("Selected role")).toHaveText("viewer");
  await page.goto(`${base}?scenario=empty`);
  await expect(page.locator("#desktop-team")).toBeDisabled();
});

test("a mobile dropdown stays inside the drawer and Escape dismisses only the top layer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
  const trigger = drawer.getByRole("combobox", { name: "Current team" });
  await trigger.click();
  await expect(drawer.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await drawer.getByRole("option").filter({ hasText: "Platform reliability" }).click();
  await expect(drawer).not.toBeVisible();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Platform reliability", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Navigation", exact: true })).toBeFocused();
});

test("mobile title actions stay inline and the borderless navigation opens a brand-aligned close icon", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [487, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base);
      await page.evaluate(() => document.fonts.ready);
      const title = page.getByRole("heading", { name: "Team workspace", exact: true });
      const create = page.getByRole("button", { name: "Create team", exact: true });
      const titleBox = (await title.boundingBox())!;
      const createBox = (await create.boundingBox())!;
      expect(createBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
      expect(Math.abs((titleBox.y + titleBox.height / 2) - (createBox.y + createBox.height / 2))).toBeLessThanOrEqual(2);
      expect(titleBox.height).toBeLessThanOrEqual(34);
      const descriptionBox = (await page.locator(".page-header p").boundingBox())!;
      expect(descriptionBox.y).toBeGreaterThanOrEqual(Math.max(titleBox.y + titleBox.height, createBox.y + createBox.height));
      const navigation = page.getByRole("button", { name: "Navigation", exact: true });
      await expect(navigation).toHaveCSS("border-top-width", "0px");
      await navigation.click();
      const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
      const close = drawer.getByRole("button", { name: "Close navigation", exact: true });
      await expect(close).toBeFocused();
      const brandBox = (await drawer.locator(".brand").boundingBox())!;
      const closeBox = (await close.boundingBox())!;
      expect(closeBox.x).toBeGreaterThanOrEqual(brandBox.x + brandBox.width);
      expect(Math.abs((brandBox.y + brandBox.height / 2) - (closeBox.y + closeBox.height / 2))).toBeLessThanOrEqual(2);
      expect(closeBox.width).toBeGreaterThanOrEqual(44);
      expect(closeBox.height).toBeGreaterThanOrEqual(44);
      await close.click();
      await expect(drawer).not.toBeVisible();
      await expect(navigation).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 390) await page.screenshot({ path: `.impeccable/review/mobile-${theme}-header.png` });
    }
  }
});

test("full account names remain available while long names use visual ellipsis", async ({ page }) => {
  await page.goto(base);
  await expect(page.locator(".desktop-navigation .account-name")).toHaveText("Alex Morgan Rivera");
  await page.goto(`${base}?scenario=long-account`);
  const name = page.locator(".desktop-navigation .account-name");
  await expect(name).toHaveText("Alexandria Dominique Morgan Rivera-Williams");
  await expect(page.locator(".desktop-navigation .account-link")).toHaveAccessibleName("Account settings for Alexandria Dominique Morgan Rivera-Williams");
  await expect(name).toHaveCSS("text-overflow", "ellipsis");
  expect(await name.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await expect(page.getByRole("dialog").locator(".account-name")).toHaveText("Alexandria Dominique Morgan Rivera-Williams");
});

test("team selection sits above navigation with compact options matching the trigger width", async ({ page }) => {
  await page.goto(base);
  const trigger = page.locator("#desktop-team");
  const rail = page.locator(".desktop-navigation");
  const brandBox = await rail.locator(".brand").boundingBox();
  const navBox = await rail.getByRole("navigation").boundingBox();
  const teamBox = await trigger.boundingBox();
  expect(teamBox!.y).toBeGreaterThan(brandBox!.y + brandBox!.height);
  expect(teamBox!.y + teamBox!.height).toBeLessThan(navBox!.y);
  expect(teamBox!.width).toBeGreaterThanOrEqual(190);
  expect(teamBox!.width).toBeLessThanOrEqual(200);
  await trigger.press("Space");
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  const popupBox = await list.boundingBox();
  expect(Math.abs(popupBox!.width - teamBox!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(popupBox!.x - teamBox!.x)).toBeLessThanOrEqual(1);
  expect(popupBox!.y).toBeGreaterThan(teamBox!.y + teamBox!.height);
  expect(popupBox!.height).toBeLessThanOrEqual(90);
  for (const option of await page.getByRole("option").all()) await expect(option).toHaveCSS("min-height", "36px");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Load long team" }).click();
  await trigger.click();
  const longOption = page.getByRole("option");
  await expect(longOption).toContainText("A very long team name for a developer group investigating international checkout");
  await expect(longOption).toContainText("Admin");
  expect(await list.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await longOption.locator(".dropdown-option-title").evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  expect(Math.abs((await list.boundingBox())!.width - teamBox!.width)).toBeLessThanOrEqual(1);
});

test("primary actions are black or white and the sidebar uses neutral surfaces in each theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(base);
  const rail = page.locator(".desktop-navigation");
  const action = page.getByRole("button", { name: "Create team", exact: true });
  for (const [theme, background, foreground, hover, navigation] of [
    ["light", "rgb(0, 0, 0)", "rgb(255, 255, 255)", "rgb(39, 39, 42)", "rgb(244, 244, 245)"],
    ["dark", "rgb(255, 255, 255)", "rgb(24, 24, 27)", "rgb(228, 228, 231)", "rgb(25, 25, 28)"],
  ]) {
    await page.mouse.move(600, 600);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(action).toHaveCSS("background-color", background);
    await expect(action).toHaveCSS("color", foreground);
    await expect(rail).toHaveCSS("background-color", navigation);
    await action.hover();
    await expect(action).toHaveCSS("background-color", hover);
    await expect(action).toHaveCSS("color", foreground);
    if (theme === "light") await rail.getByRole("button", { name: "Switch to dark theme" }).click();
  }
});

test("light workspace surfaces match the sidebar's neutral white and gray palette", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(base);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(250, 250, 250)");
  await expect(page.locator(".text-panel")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator(".text-panel")).toHaveCSS("border-top-color", "rgb(228, 228, 231)");
  await expect(page.locator("h1")).toHaveCSS("color", "rgb(39, 39, 42)");
  await expect(page.locator(".page-header p")).toHaveCSS("color", "rgb(98, 98, 107)");
  await choose(page);
  await expect(page.locator("thead th").first()).toHaveCSS("background-color", "rgb(244, 244, 245)");
  await expect(page.locator(".technical-value")).toHaveCSS("background-color", "rgb(244, 244, 245)");
  await expect(page.locator(".desktop-navigation")).toHaveCSS("background-color", "rgb(244, 244, 245)");
});

test("theme toggle uses neutral charcoal, respects the system initially, and persists an explicit preference", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(base);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.locator("html").evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgb(25, 25, 28)");
  await expect(page.locator(".text-panel")).toHaveCSS("background-color", "rgb(30, 30, 33)");
  const desktop = page.locator(".desktop-navigation");
  await desktop.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await desktop.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await choose(page);
  await expect(page.getByRole("heading", { name: "Checkout engineering", exact: true })).toBeVisible();
  const secondTab = await page.context().newPage();
  await secondTab.goto(base);
  await expect(secondTab.locator("html")).toHaveAttribute("data-theme", "dark");
  await desktop.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(secondTab.locator("html")).toHaveAttribute("data-theme", "light");
  await secondTab.close();
});

test("theme toggle sits right of Sign out on the same row across themes and screen sizes", async ({ page }) => {
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base);
    if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
    const navigation = page.locator(width < 768 ? ".navigation-drawer" : ".desktop-navigation");
    const signOut = navigation.getByRole("button", { name: "Sign out", exact: true });
    await expect(signOut.locator("..")).toHaveAttribute("method", "post");
    await expect(signOut.locator("..")).toHaveAttribute("action", "/sign-out");
    const toggle = navigation.getByRole("button", { name: /Switch to (light|dark) theme/ });
    for (let change = 0; change < 2; change++) {
      const signOutBox = (await signOut.boundingBox())!;
      const toggleBox = (await toggle.boundingBox())!;
      expect(toggleBox.x).toBeGreaterThan(signOutBox.x + signOutBox.width);
      expect(Math.abs(toggleBox.y - signOutBox.y)).toBeLessThanOrEqual(1);
      expect(toggleBox.x + toggleBox.width).toBeLessThanOrEqual((await navigation.boundingBox())!.x + (await navigation.boundingBox())!.width);
      await signOut.focus();
      await page.keyboard.press("Tab");
      await expect(toggle).toBeFocused();
      const theme = await page.locator("html").getAttribute("data-theme");
      await page.keyboard.press("Enter");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme === "dark" ? "light" : "dark");
    }
    if (width < 768) await page.keyboard.press("Escape");
  }
});

test("theme toggle remains usable on mobile and when preference storage is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error("Storage blocked"); };
    Storage.prototype.setItem = () => { throw new Error("Storage blocked"); };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(base);
  await page.getByRole("button", { name: "Navigation", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Navigation", exact: true });
  await drawer.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(drawer.getByRole("button", { name: "Switch to light theme" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("the application serves its own inert SVG mark and favicon source", async ({ request }) => {
  const response = await request.get("http://127.0.0.1:3101/reprorelay-mark.svg");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/svg+xml");
  const svg = await response.text();
  expect(svg).toContain('id="relay-mark"');
  expect(svg).toContain("R's ReproRelay");
  expect(svg).not.toMatch(/<script|https?:\/\/(?!www\.w3\.org)/i);
});

test("workspace palette, dropdown, and responsive layouts have durable visual coverage", async ({ page }) => {
  test.setTimeout(60000);
  const directory = ".impeccable/review";
  await mkdir(directory, { recursive: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const [label, width, height] of [["desktop", 1440, 900], ["tablet", 1024, 768], ["mobile", 390, 844], ["narrow", 320, 740]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(base);
    if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
    await page.locator(width < 768 ? "#mobile-team" : "#desktop-team").click();
    await page.getByRole("option").filter({ hasText: "Checkout engineering" }).click();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${directory}/${label}-selected.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width === 1440 || width === 390) {
      if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
      await page.locator(width < 768 ? "#mobile-team" : "#desktop-team").press("Space");
      await expect(page.getByRole("listbox")).toBeVisible();
      const bounds = await page.getByRole("listbox").boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `${directory}/${label}-dropdown.png` });
    }
  }
  const contrastResults = [];
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const pairs = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    function luminance(token: string) {
      const hex = style.getPropertyValue(`--${token}`).trim().replace("#", "");
      const rgb = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255).map((x) => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
      return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
    }
    const pairs = [["ink", "surface"], ["ink-secondary", "canvas"], ["ink-secondary", "surface-subtle"], ["action-ink", "action"], ["action-ink", "action-hover"], ["navigation-text", "navigation"], ["navigation-muted", "navigation"], ["navigation-text", "navigation-selected"], ["navigation-muted", "navigation-selected"], ["navigation-control-border", "navigation"], ["ink", "selected"], ["success", "success-soft"], ["information", "information-soft"], ["warning", "warning-soft"], ["danger", "danger-soft"], ["action-border", "surface"]];
    return pairs.map(([foreground, background]) => {
      const a = luminance(foreground);
      const b = luminance(background);
      return { foreground, background, ratio: +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(2) };
    });
    });
    contrastResults.push(...pairs.map((pair) => ({ theme, ...pair })));
  }
  for (const pair of contrastResults) expect(pair.ratio, `${pair.theme}: ${pair.foreground} on ${pair.background}`).toBeGreaterThanOrEqual(pair.foreground === "navigation-control-border" ? 3 : 4.5);
  expect(errors).toEqual([]);
  for (const [label, width, height] of [["desktop", 1440, 900], ["tablet", 1024, 768], ["mobile", 390, 844], ["narrow", 320, 740]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(base);
    if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
    await page.locator(width < 768 ? "#mobile-team" : "#desktop-team").click();
    await page.getByRole("option").filter({ hasText: "Checkout engineering" }).click();
    if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
    await page.locator(width < 768 ? ".navigation-drawer" : ".desktop-navigation").getByRole("button", { name: "Switch to dark theme" }).click();
    if (width < 768) await page.keyboard.press("Escape");
    await page.screenshot({ path: `${directory}/${label}-dark.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width === 1440 || width < 768) {
      if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
      const trigger = page.locator(width < 768 ? "#mobile-team" : "#desktop-team");
      await trigger.click();
      const popup = page.getByRole("listbox");
      expect(Math.abs((await popup.boundingBox())!.width - (await trigger.boundingBox())!.width)).toBeLessThanOrEqual(1);
      if (width < 768) await expect(page.getByRole("option").first()).toHaveCSS("min-height", "44px");
      await page.screenshot({ path: `${directory}/${label}-dark-dropdown.png` });
      await page.keyboard.press("Escape");
    }
    await page.evaluate(() => { window.localStorage.removeItem("reprorelay-theme"); document.documentElement.dataset.theme = "light"; });
  }
  await writeFile(`${directory}/ui-metrics.json`, JSON.stringify({ source: "Synthetic fixture, not live authentication", widths: [1440, 1024, 390, 320], contrastResults, pageErrors: errors }, null, 2));
});
