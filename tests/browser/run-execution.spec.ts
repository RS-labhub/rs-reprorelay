import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const teamId = "syntheticrunteam";
const runId = "syntheticqueued";
const handoff = (page: Page) => page.getByRole("region", { name: "Execution handoff", exact: true });
const command = `bun run factory:once --execute --run-id ${runId}`;

async function open(page: Page, scenario = "runs-handoff") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Checkout engineering workspace", exact: true }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Runs", exact: true }).filter({ visible: true }).click();
  await page.getByRole("combobox", { name: "Run status", exact: true }).click();
  await page.getByRole("option", { name: "Queued", exact: true }).click();
  await inspect(page);
}

async function inspect(page: Page) {
  await page.getByRole("button", { name: `Inspect run ${runId}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Run details", exact: true })).toBeFocused();
  await expect(handoff(page)).toBeVisible();
}

async function readonly(page: Page) {
  await expect(page.getByLabel("Run mutation count", { exact: true })).toHaveText("0");
  await expect(page.getByRole("button", { name: /Approve and queue|Start browser|Claim run|Retry run|Expire lease/ })).toHaveCount(0);
}

async function availability(page: Page, options: { gate?: "enabled" | "disabled"; status?: number; foreign?: boolean; hold?: boolean } = {}) {
  const calls: { method: string; teamId: string | null; runId: string | null }[] = [];
  let release: (() => void) | undefined;
  const done = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/workspace/execution?*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({ method: request.method(), teamId: url.searchParams.get("teamId"), runId: url.searchParams.get("runId") });
    if (options.hold) await done;
    await route.fulfill({ status: options.status ?? 200, json: options.status ? { error: "Synthetic provider text must remain hidden" } : { teamId: options.foreign ? "foreignteam" : teamId, runId, gate: options.gate ?? "disabled", worker: "unconfirmed" } });
  });
  return { calls, release: () => release?.() };
}

test("queued approval waits without fetching availability, claiming or starting execution", async ({ page }) => {
  const broker = await availability(page);
  await open(page);
  await expect(handoff(page).getByRole("status")).toHaveText("Waiting for an operator");
  await expect(handoff(page)).toContainText("No worker availability has been confirmed");
  await expect(handoff(page)).toContainText("browser-step progress is not recorded");
  await handoff(page).getByText("Operator handoff instructions", { exact: true }).click();
  await expect(handoff(page).getByText(command, { exact: true })).toBeVisible();
  await expect(handoff(page)).toContainText("After separate execution and spending approval");
  await expect(handoff(page)).toContainText("Vendor recording remains disabled");
  expect(broker.calls).toEqual([]);
  await readonly(page);
});

for (const gate of ["disabled", "enabled"] as const) {
  test(`${gate} gate is read explicitly and never establishes worker presence or a run claim`, async ({ page }) => {
    const broker = await availability(page, { gate });
    await open(page);
    const check = handoff(page).getByRole("button", { name: "Check execution availability", exact: true });
    await check.focus(); await page.keyboard.press("Enter");
    await expect(handoff(page).getByRole("status")).toHaveText(gate === "enabled" ? "Waiting for an operator" : "Execution unavailable");
    await expect(handoff(page)).toContainText(gate === "enabled" ? "Worker presence is unconfirmed" : "browser execution is disabled");
    await expect(check).toBeFocused();
    expect(broker.calls).toEqual([{ method: "GET", teamId, runId }]);
    await expect(page.getByRole("list", { name: "Recorded run events" })).not.toContainText("Run picked up");
    await readonly(page);
  });
}

for (const failure of ["denied", "foreign"] as const) {
  test(`${failure} availability responses hide provider data and do not retry`, async ({ page }) => {
    const broker = await availability(page, failure === "denied" ? { status: 403 } : { foreign: true });
    await open(page);
    await handoff(page).getByRole("button", { name: "Check execution availability", exact: true }).click();
    await expect(handoff(page).getByRole("status")).toHaveText("Execution unavailable");
    await expect(handoff(page)).toContainText("unable to confirm access");
    await expect(page.getByText("Synthetic provider text must remain hidden", { exact: false })).toHaveCount(0);
    expect(broker.calls).toHaveLength(1);
    await readonly(page);
  });
}

for (const [scenario, explanation] of [
  ["viewer", "current membership can inspect"],
  ["stale", "thirty-minute claim window"],
  ["busy", "still owns this team's execution slot"],
  ["limit", "five-claim limit"],
  ["budget", "shared lifetime $5 USD allowance"],
  ["pricing", "spending balance or reviewed execution cost is unavailable"],
  ["invalid", "saved plan could not be confirmed"],
  ["denied", "access and execution requirements could not be confirmed"],
  ["foreign", "access and execution requirements could not be confirmed"],
] as const) {
  test(`${scenario} readiness withholds the operator command and availability control`, async ({ page }) => {
    const broker = await availability(page);
    await open(page, `runs-handoff-${scenario}`);
    await expect(handoff(page)).toContainText(explanation);
    await expect(handoff(page).getByRole("button", { name: "Check execution availability", exact: true })).toHaveCount(0);
    await expect(handoff(page).getByText("Operator handoff instructions", { exact: true })).toHaveCount(0);
    expect(broker.calls).toEqual([]);
    await readonly(page);
  });
}

test("loading execution requirements withhold old controls and recover through the same subscription", async ({ page }) => {
  const broker = await availability(page);
  await open(page, "runs-handoff-loading");
  await expect(handoff(page).getByRole("status")).toContainText("Checking this request's execution requirements");
  await expect(handoff(page).getByRole("button")).toHaveCount(0);
  await page.getByRole("button", { name: "Restore execution subscription", exact: true }).click();
  await expect(handoff(page).getByRole("status")).toHaveText("Waiting for an operator");
  for (const [control, text] of [["Simulate execution error", "Execution unavailable"], ["Simulate execution loading", "Checking this request's execution requirements"]]) {
    await page.getByRole("button", { name: control, exact: true }).click();
    await expect(handoff(page).getByRole("status")).toContainText(text);
    await expect(handoff(page).getByRole("button")).toHaveCount(0);
    await page.getByRole("button", { name: "Restore execution subscription", exact: true }).click();
    await expect(handoff(page).getByRole("status")).toHaveText("Waiting for an operator");
  }
  expect(broker.calls).toEqual([]);
  await readonly(page);
});

test("availability checking is bounded to one pending read and a late response cannot restore a disposed view", async ({ page }) => {
  const broker = await availability(page, { gate: "enabled", hold: true });
  await open(page);
  const check = handoff(page).getByRole("button", { name: "Check execution availability", exact: true });
  await check.click();
  await expect(check).toBeDisabled();
  await expect(handoff(page).getByRole("status")).toHaveText("Checking the local execution gate...");
  await expect.poll(() => broker.calls.length).toBe(1);
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await expect(handoff(page)).toHaveCount(0);
  const response = page.waitForResponse(response => response.url().includes("/api/workspace/execution?"));
  broker.release(); await response;
  await inspect(page);
  await expect(handoff(page)).toContainText("No worker availability has been confirmed");
  await expect(handoff(page)).not.toContainText("reported an enabled execution gate");
  expect(broker.calls).toHaveLength(1);
  await readonly(page);
});

for (const control of ["Simulate role demotion", "Remove all memberships", "Simulate session loss", "Simulate connection loss"] as const) {
  test(`${control} disposes previously available handoff context`, async ({ page }) => {
    const broker = await availability(page, { gate: "enabled" });
    await open(page);
    await handoff(page).getByRole("button", { name: "Check execution availability", exact: true }).click();
    await expect(handoff(page)).toContainText("Worker presence is unconfirmed");
    await page.getByRole("button", { name: control, exact: true }).click();
    await expect(handoff(page)).toHaveCount(0);
    await expect(page.getByText(command, { exact: true })).toHaveCount(0);
    expect(broker.calls).toHaveLength(1);
    await readonly(page);
  });
}

test("recorded claim and terminal results replace the waiting view without fabricated browser-step progress", async ({ page }) => {
  const broker = await availability(page);
  await open(page);
  await expect(page.getByRole("list", { name: "Recorded run events" }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Record synthetic run claim", exact: true }).click();
  await expect(handoff(page)).toHaveCount(0);
  await expect(page.locator(".run-next-action")).toContainText("Status: Running");
  await expect(page.getByRole("list", { name: "Recorded run events" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("No individual click outcome recorded.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Record synthetic completed result", exact: true }).click();
  await expect(page.locator(".run-next-action")).toContainText("Status: Completed");
  await expect(page.getByRole("status").filter({ hasText: "Assertion mismatch" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Recorded run events" }).getByRole("listitem")).toHaveCount(4);
  await expect(handoff(page)).toHaveCount(0);
  expect(broker.calls).toEqual([]);
  await readonly(page);
});

for (const theme of ["light", "dark"] as const) {
  for (const scenario of ["budget", "pricing"] as const) {
    test(`${theme} ${scenario} blocker remains readable at 320px without execution controls`, async ({ page }) => {
      await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
      await page.setViewportSize({ width: 320, height: 1000 });
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      const broker = await availability(page);
      await open(page, `runs-handoff-${scenario}`);
      await expect(handoff(page)).toContainText(scenario === "budget" ? "shared lifetime $5 USD allowance" : "reviewed execution cost is unavailable");
      await expect(handoff(page).getByRole("button", { name: "Check execution availability", exact: true })).toHaveCount(0);
      await expect(handoff(page).getByText(command, { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const directory = ".impeccable/review/spending";
      await mkdir(directory, { recursive: true });
      await page.screenshot({ path: `${directory}/${theme}-320-${scenario}.png`, fullPage: true, animations: "disabled" });
      expect(errors).toEqual([]);
      expect(broker.calls).toEqual([]);
      await readonly(page);
    });
  }
  for (const width of [1440, 1024, 390, 320]) {
    test(`${theme} handoff at ${width}px keeps keyboard focus, readable instructions and bounded width`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
      await page.setViewportSize({ width, height: 1000 });
      const broker = await availability(page, { gate: "disabled" });
      await open(page);
      const check = handoff(page).getByRole("button", { name: "Check execution availability", exact: true });
      await check.focus(); await page.keyboard.press("Enter");
      await expect(handoff(page).getByRole("status")).toHaveText("Execution unavailable");
      await expect(check).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(handoff(page).locator("summary")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(handoff(page).getByText(command, { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const directory = ".impeccable/review/run-execution";
      await mkdir(directory, { recursive: true });
      await page.screenshot({ path: `${directory}/${theme}-${width}.png`, fullPage: true, animations: "disabled" });
      expect(errors).toEqual([]);
      expect(broker.calls).toHaveLength(1);
      await readonly(page);
    });
  }
}
