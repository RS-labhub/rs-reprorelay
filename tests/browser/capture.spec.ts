import { expect, test, type Page } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";

const base = "http://127.0.0.1:" + (process.env.REPRORELAY_UI_FIXTURE_PORT || "3103");
const origin = "https://fixture.reprorelay.dev";
const sessionConsent = /I consent to click-only capture/;
async function screen(page: Page, scenario = "capture") {
  await page.goto(base + "/?scenario=" + scenario);
  await page.getByRole("button", { name: "Record session", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Record a session", exact: true })).toBeFocused();
}
async function targetRoutes(page: Page, installed = true, configuredOrigin = base) {
  const script = await readFile("public/reprorelay-recorder-v1.js", "utf8");
  await page.context().route(origin + "/**", async (route) => {
    if (route.request().url() === origin + "/recorder.js") return route.fulfill({ contentType: "text/javascript", body: script });
    return route.fulfill({ contentType: "text/html", body: '<!doctype html><html><head><title>Synthetic recorder target</title></head><body><h1>Synthetic target page</h1><button data-testid="menu-toggle">Toggle menu</button><button data-testid="help-toggle">Toggle help</button><button>Unhooked action</button><input aria-label="Synthetic private input" data-testid="private-input"><div data-reprorelay-private><button data-testid="private-control">Private region</button></div><p data-testid="panel-status">Synthetic page text must not be collected</p>' + (installed ? '<script src="/recorder.js" data-workspace-origin="' + configuredOrigin + '"></script>' : "") + "</body></html>" });
  });
}
async function openTarget(page: Page) {
  await page.getByRole("checkbox", { name: sessionConsent }).check();
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open approved target", exact: true }).click();
  const target = await opened;
  await expect(page.getByRole("heading", { name: "Waiting for consent in the target tab", exact: true })).toBeVisible();
  return target;
}
async function record(page: Page) {
  await targetRoutes(page);
  await screen(page);
  const target = await openTarget(page);
  await target.getByRole("checkbox", { name: /I consent to collecting supported clicks/ }).check();
  await target.getByRole("button", { name: "Start recording", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recording supported clicks", exact: true })).toBeVisible();
  return target;
}
async function review(page: Page) {
  const target = await record(page);
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await page.getByRole("button", { name: "Stop and review", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review captured steps", exact: true })).toBeFocused();
  return target;
}
async function preview(page: Page) {
  await page.getByRole("button", { name: "Add expected outcome", exact: true }).click();
  await page.getByRole("textbox", { name: "Test ID for expected outcome 2", exact: true }).fill("panel-status");
  await page.getByRole("textbox", { name: "Expected text for outcome 2", exact: true }).fill("Open");
  await page.getByRole("checkbox", { name: /I reviewed these selectors/ }).check();
  await page.getByRole("button", { name: "Preview reviewed capture", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Exact private capture preview", exact: true })).toBeFocused();
}

test("dedicated recorder keeps manual plans available and requires workspace consent before opening a target", async ({ page }) => {
  await screen(page);
  await expect(page.getByRole("heading", { name: "Reproduction plan", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open approved target", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page.getByRole("button", { name: "Record session", exact: true })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Reproduction plan", exact: true })).toBeVisible();
  await expect(page.getByLabel("Capture saves", { exact: true })).toHaveText("0");
});

test("target consent, pause/resume and sensitive exclusions produce only supported click selectors", async ({ page }) => {
  await targetRoutes(page); await screen(page);
  const target = await openTarget(page);
  await expect(target.getByRole("button", { name: "Start recording", exact: true })).toBeDisabled();
  await target.getByRole("button", { name: "Toggle help", exact: true }).click();
  await target.getByRole("checkbox", { name: /I consent to collecting supported clicks/ }).check();
  await target.getByRole("button", { name: "Start recording", exact: true }).click();
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await target.getByRole("textbox", { name: "Synthetic private input" }).fill("synthetic-private-value");
  await target.getByRole("button", { name: "Private region", exact: true }).click();
  await page.getByRole("button", { name: "Pause recording", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Paused", exact: true })).toBeVisible();
  await target.getByRole("button", { name: "Toggle help", exact: true }).click();
  await page.getByRole("button", { name: "Resume recording", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recording supported clicks", exact: true })).toBeVisible();
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await page.getByRole("button", { name: "Stop and review", exact: true }).click();
  const actions = page.getByRole("list", { name: "Captured plan actions", exact: true });
  await expect(actions.getByRole("listitem")).toHaveCount(2);
  await expect(actions).toContainText("menu-toggle");
  await expect(actions).not.toContainText(/help-toggle|private-input|private-control|synthetic-private-value|Synthetic page text/);
});

test("review removes sensitive selectors before transmission and attaches only the exact reviewed preview", async ({ page }) => {
  const target = await record(page);
  await target.getByRole("button", { name: "Toggle help", exact: true }).click();
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await page.getByRole("button", { name: "Stop and review", exact: true }).click();
  await page.getByRole("button", { name: "Remove captured action 1", exact: true }).click();
  await preview(page);
  await page.getByRole("button", { name: "Save private capture", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Private capture saved", exact: true })).toBeVisible();
  await expect(page.getByLabel("Capture saves", { exact: true })).toHaveText("1");
  await page.getByText("Synthetic submitted payload", { exact: true }).click();
  const payload = page.getByLabel("Synthetic capture payload", { exact: true });
  await expect(payload).toContainText('"reviewedForSensitiveData":true');
  await expect(payload).toContainText("menu-toggle");
  await expect(payload).not.toContainText(/help-toggle|"capture"|"clicks"|"review":/);
  await expect(page.getByRole("button", { name: /Execute|Request independent approval|Share with team/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to report", exact: true }).click();
  await expect(page.locator(".report-description")).toContainText("Expected the menu to open");
  await expect(page.getByText("No plan has been requested for this report.", { exact: true })).toBeVisible();
});

test("edits invalidate attestation and preview, and a missing expectation cannot be saved", async ({ page }) => {
  await review(page);
  await expect(page.getByRole("button", { name: "Preview reviewed capture", exact: true })).toBeDisabled();
  await page.getByRole("checkbox", { name: /I reviewed these selectors/ }).check();
  await page.getByRole("button", { name: "Preview reviewed capture", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save private capture", exact: true })).toHaveCount(0);
  await preview(page);
  await page.getByRole("textbox", { name: "Expected text for outcome 2", exact: true }).fill("Closed");
  await expect(page.getByRole("checkbox", { name: /I reviewed these selectors/ })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Save private capture", exact: true })).toHaveCount(0);
});

for (const action of ["Discard capture", "Back to report", "Simulate role loss", "Simulate connection loss", "Disable capture externally"]) {
  test(action + " disposes local capture and stops target observation", async ({ page }) => {
    const target = await record(page);
    await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("list", { name: "Captured plan actions", exact: true })).toHaveCount(0);
    await expect(target.getByText("Capture ended. Unsaved steps were discarded.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Capture saves", { exact: true })).toHaveText("0");
  });
}
test("target closure interrupts without preserving an incomplete capture", async ({ page }) => {
  const target = await record(page);
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await target.close();
  await expect(page.locator(".capture-announcement")).toContainText("recorder connection could not be maintained");
  await expect(page.getByRole("list", { name: "Captured plan actions", exact: true })).toHaveCount(0);
});
for (const configuration of ["missing", "wrong-origin"]) {
  test("a " + configuration + " target script never starts recording", async ({ page }) => {
    await targetRoutes(page, configuration !== "missing", configuration === "wrong-origin" ? "https://other.reprorelay.dev" : base);
    await screen(page);
    await page.getByRole("checkbox", { name: sessionConsent }).check();
    await page.getByRole("button", { name: "Open approved target", exact: true }).click();
    await expect(page.getByText(/recorder connection could not be maintained/)).toBeVisible({ timeout: 10000 });
    await expect(page.getByLabel("Capture saves", { exact: true })).toHaveText("0");
  });
}
test("target navigation clears the unsaved sequence", async ({ page }) => {
  const target = await record(page);
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await target.goto(origin + "/other");
  await expect(page.locator(".capture-announcement")).toContainText(/interrupted or discarded|connection could not be maintained/, { timeout: 10000 });
  await expect(page.getByRole("list", { name: "Captured plan actions", exact: true })).toHaveCount(0);
});
test("fixed local review lifetime expires without a background save", async ({ page }) => {
  await page.clock.install();
  await review(page);
  await page.clock.fastForward(10 * 60 * 1000 + 1000);
  await expect(page.locator(".capture-announcement")).toContainText("ten-minute capture window ended");
  await expect(page.getByRole("list", { name: "Captured plan actions", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Capture saves", { exact: true })).toHaveText("0");
});
test("eleven captured clicks stop collection with an explicit limit notice", async ({ page }) => {
  const target = await record(page);
  for (let index = 0; index < 11; index++) await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await expect(page.getByRole("list", { name: "Captured plan actions", exact: true }).getByRole("listitem")).toHaveCount(11);
  await expect(page.locator(".capture-announcement")).toContainText("eleven-click limit");
});
for (const scenario of ["capture-denied", "capture-uncertain", "capture-wrong-receipt"]) {
  test(scenario + " hides or locks obsolete data without replaying a save", async ({ page }) => {
    await targetRoutes(page); await screen(page, scenario);
    const target = await openTarget(page);
    await target.getByRole("checkbox", { name: /I consent to collecting supported clicks/ }).check();
    await target.getByRole("button", { name: "Start recording", exact: true }).click();
    await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
    await page.getByRole("button", { name: "Stop and review", exact: true }).click();
    await preview(page);
    await page.getByRole("button", { name: "Save private capture", exact: true }).click();
    await expect(page.getByLabel("Capture saves", { exact: true })).toHaveText("1");
    await expect(page.getByLabel("Navigation locked", { exact: true })).toHaveText("true");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Private capture saved", exact: true })).toHaveCount(0);
    await expect(page.getByText("synthetic raw provider text must stay hidden", { exact: true })).toHaveCount(0);
  });
}
test("private deletion requires consequence review and preserves the report", async ({ page }) => {
  await review(page); await preview(page);
  await page.getByRole("button", { name: "Save private capture", exact: true }).click();
  await page.getByRole("button", { name: "Delete private capture", exact: true }).click();
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Keep unchanged", exact: true }).click();
  await expect(page.getByLabel("Capture deletions", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Delete private capture", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete private capture", exact: true }).click();
  await expect(page.getByLabel("Capture deletions", { exact: true })).toHaveText("1");
  await expect(page.getByRole("button", { name: "Open approved target", exact: true })).toBeDisabled();
});
test("pending saves lock navigation and do not accept a second submission", async ({ page }) => {
  await targetRoutes(page); await screen(page, "capture-pending");
  const target = await openTarget(page);
  await target.getByRole("checkbox", { name: /I consent to collecting supported clicks/ }).check();
  await target.getByRole("button", { name: "Start recording", exact: true }).click();
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await page.getByRole("button", { name: "Stop and review", exact: true }).click();
  await preview(page);
  await page.getByRole("button", { name: "Save private capture", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saving private capture…", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Back to report", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Navigation locked", { exact: true })).toHaveText("true");
  await expect(page.getByLabel("Capture saves", { exact: true })).toHaveText("1");
  await page.getByRole("button", { name: "Resolve pending save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Private capture saved", exact: true })).toBeVisible();
  await expect(page.getByLabel("Navigation locked", { exact: true })).toHaveText("false");
});
test("a late save response after role loss cannot restore a hidden capture", async ({ page }) => {
  await targetRoutes(page); await screen(page, "capture-pending");
  const target = await openTarget(page);
  await target.getByRole("checkbox", { name: /I consent to collecting supported clicks/ }).check();
  await target.getByRole("button", { name: "Start recording", exact: true }).click();
  await target.getByRole("button", { name: "Toggle menu", exact: true }).click();
  await page.getByRole("button", { name: "Stop and review", exact: true }).click();
  await preview(page);
  await page.getByRole("button", { name: "Save private capture", exact: true }).click();
  await page.getByRole("button", { name: "Simulate role loss", exact: true }).click();
  await page.getByRole("button", { name: "Resolve pending save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Private capture saved", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Record session", exact: true })).toHaveCount(0);
});
test("viewer and unavailable/loading targets cannot start capture", async ({ page }) => {
  await page.goto(base + "/?scenario=capture-viewer");
  await expect(page.getByRole("button", { name: "Record session", exact: true })).toHaveCount(0);
  await screen(page, "capture-disabled");
  await expect(page.getByRole("button", { name: "Open approved target", exact: true })).toHaveCount(0);
  await page.getByText("Target recorder setup", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Enable target capture", exact: true })).toBeDisabled();
});
for (const theme of ["light", "dark"]) {
  for (const width of [1440, 1024, 390, 320]) {
    test("recording screen and exact preview fit " + theme + " " + width, async ({ page }) => {
      await mkdir("artifacts/capture-ui", { recursive: true });
      await page.setViewportSize({ width, height: 900 });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.name));
      await review(page); await preview(page);
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: "artifacts/capture-ui/review-" + theme + "-" + width + ".png", fullPage: true, animations: "disabled" });
      expect(errors).toEqual([]);
      await page.getByRole("button", { name: "Back to report", exact: true }).click();
    });
  }
}
