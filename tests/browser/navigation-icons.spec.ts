import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;

test("Reports has a document icon distinct from Workspaces in desktop and mobile navigation", async ({ page }) => {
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
    expect(reportShape).not.toBe(await navigation.getByRole("link", { name: "Workspaces", exact: true }).locator("svg").innerHTML());
    await expect(reportIcon.locator("path")).toHaveCount(2);
    await expect(reportIcon.locator("rect")).toHaveCount(0);
    await page.screenshot({ path: `.impeccable/review/navigation-report-icon-${width}.png` });
  }
});
