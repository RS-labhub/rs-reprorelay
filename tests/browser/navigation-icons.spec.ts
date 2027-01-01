import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("Reports has a document icon distinct from Overview in desktop and mobile navigation", async ({ page }) => {
  await mkdir(".impeccable/review", { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}?scenario=settings`);
    await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
    if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
    const navigation = page.locator(width < 768 ? ".navigation-drawer" : ".desktop-navigation");
    const reports = navigation.getByRole("link", { name: "Reports", exact: true });
    const reportIcon = reports.locator("svg");
    await expect(reports).toBeVisible();
    await expect(reportIcon).toHaveAttribute("aria-hidden", "true");
    await expect(reportIcon).toHaveAttribute("width", "18");
    const reportShape = await reportIcon.innerHTML();
    await expect(navigation.getByRole("link", { name: "Workspaces", exact: true })).toHaveCount(0);
    await expect(navigation.getByText("This team", { exact: true })).toHaveCount(0);
    expect(reportShape).not.toBe(await navigation.getByRole("link", { name: "Overview", exact: true }).locator("svg").innerHTML());
    await expect(reportIcon.locator("path")).toHaveCount(2);
    await expect(reportIcon.locator("rect")).toHaveCount(0);
    await page.screenshot({ path: `.impeccable/review/navigation-report-icon-${width}.png` });
  }
});

test("refresh and switching teams preserve the tab, and the brand returns to the chooser", async ({ page }) => {
  await page.goto(`${base}?scenario=settings`);
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Platform reliability");
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Reports");
  await page.locator("#desktop-team").click();
  await page.getByRole("option").filter({ hasText: "Checkout engineering" }).click();
  await expect(page.locator("h1")).toHaveText("Reports");
  await expect(page.locator(".section-team")).toContainText("Checkout engineering");
  await page.reload();
  await expect(page.locator(".section-team")).toContainText("Checkout engineering");
  await expect(page.locator(".desktop-navigation .brand")).toHaveText("'s ReproRelay");
  await page.locator(".desktop-navigation .brand").click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Choose your team" })).toBeVisible();
  await page.goto(`${base}?scenario=settings&team=unrelated&tab=access`);
  await expect(page.getByRole("heading", { name: "Choose an available team" })).toBeVisible();
  await expect(page.locator(".section-team")).toHaveCount(0);
});

test("only the sidebar options scroll at short heights", async ({ page }) => {
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 480 });
    await page.goto(`${base}?scenario=settings`);
    await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
    if (width < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
    const rail = page.locator(width < 768 ? ".drawer-content" : ".desktop-navigation");
    const nav = rail.locator("nav");
    const before = await rail.locator(".team-switcher, .account-area").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
    expect(await nav.evaluate(node => CSS.supports("selector(::-webkit-scrollbar)")
      ? getComputedStyle(node, "::-webkit-scrollbar").width === "4px"
      : getComputedStyle(node).scrollbarWidth === "thin")).toBe(true);
    expect(await nav.evaluate(node => { node.scrollTop = node.scrollHeight; return node.scrollTop; })).toBeGreaterThan(0);
    expect(await rail.locator(".team-switcher, .account-area").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top))).toEqual(before);
    await expect(rail.locator(".account-area")).toBeInViewport();
  }
});
