import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const requestId = "p".repeat(22);
const teams = [{ id: "teamfixture", name: "Checkout engineering", role: "developer" }, { id: "otherteamfixture", name: "Platform reliability", role: "admin" }];
function pending() { return { requestId, comparison: "AAAA-BBBB", expiresAt: Date.now() + 120_000, state: "pending", teams, teamId: null as string | null, accessExpiresAt: null as number | null, executionEnabled: false }; }
type Context = ReturnType<typeof pending> & { runId?: string; dispatch?: { maxRuns: number } };

async function mockBroker(page: Page, options: { context?: Partial<Context>; readError?: string; approveError?: string; lostApproval?: boolean; lostRevocation?: boolean; holdApproval?: boolean } = {}) {
  let context = { ...pending(), ...options.context };
  let closed = false;
  let release: (() => void) | undefined;
  const calls: { action: string; body: unknown; method: string }[] = [];
  await page.route("**/api/workspace/worker/**", async (route) => {
    const request = route.request();
    const action = new URL(request.url()).pathname.split("/").at(-1)!;
    const body = request.method() === "POST" ? request.postDataJSON() : null;
    calls.push({ action, body, method: request.method() });
    if (action === "pairing") {
      if (closed) return route.fulfill({ status: 410, json: { error: "PAIRING_UNAVAILABLE" } });
      if (options.readError) return route.fulfill({ status: 403, json: { error: options.readError } });
      return route.fulfill({ json: context });
    }
    if (action === "approve") {
      if (options.holdApproval) await new Promise<void>((resolve) => { release = resolve; });
      if (options.approveError) return route.fulfill({ status: 403, json: { error: options.approveError } });
      context = { ...context, state: "approved", teamId: body.teamId, accessExpiresAt: Date.now() + 500_000 };
      if (options.lostApproval) return route.abort();
      return route.fulfill({ json: { ok: true } });
    }
    if (action === "revoke") {
      closed = true;
      if (options.lostRevocation) return route.abort();
      return route.fulfill({ json: { ok: true } });
    }
    throw new Error("Unexpected worker operation in browser fixture");
  });
  return { calls, release: () => release?.(), setContext: (next: Partial<Context>) => { context = { ...context, ...next }; } };
}

async function open(page: Page, scenario = "worker", deepLink = true) {
  await page.goto(`${base}?scenario=${scenario}${deepLink ? `&workerRequestId=${requestId}` : ""}`);
  if (!deepLink) {
    if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
    await page.getByRole("link", { name: "Worker pairing", exact: true }).filter({ visible: true }).click();
  }
  await expect(page.getByRole("heading", { name: "Worker pairing", exact: true })).toBeVisible();
}

async function selectTeam(page: Page, name = "Checkout engineering") {
  await page.getByRole("combobox", { name: "Grant access to team", exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
}
async function attest(page: Page) { await page.getByRole("checkbox", { name: /I compared this phrase/ }).check(); }
async function approve(page: Page) { await selectTeam(page); await attest(page); await page.getByRole("button", { name: "Approve worker access", exact: true }).click(); }
async function revokeDialog(page: Page) { await page.getByRole("button", { name: "Revoke local access", exact: true }).click(); }

test("automatic dispatch pairing discloses the exact allowance before explicit confirmation", async ({ page }) => {
  const broker = await mockBroker(page, { context: { dispatch: { maxRuns: 2 } } });
  await open(page);
  await expect(page.getByRole("heading", { name: "Automatic execution allowance" })).toBeVisible();
  await expect(page.getByText(/At most 2 paid browser sessions/)).toBeVisible();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: /authorize automatic dispatch for the selected team/ })).toBeVisible();
  expect(broker.calls.map(call => call.action)).toEqual(["pairing"]);
  await approve(page);
  await expect(page.getByRole("heading", { name: "Worker access approved", exact: true })).toBeVisible();
  expect(broker.calls.filter(call => call.action === "approve")).toHaveLength(1);
  expect(broker.calls.some(call => ["claim", "dispatch", "progress"].includes(call.action))).toBe(false);
});

test("CLI deep links only read context and require explicit team and unchecked phrase confirmation", async ({ page }) => {
  const broker = await mockBroker(page);
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await open(page);
  await expect(page.getByText("AAAA-BBBB", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Grant access to team" })).toHaveText("Choose a team explicitly");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Approve worker access" })).toBeDisabled();
  expect(broker.calls.map(({ action, method }) => ({ action, method }))).toEqual([{ action: "pairing", method: "GET" }]);
  await selectTeam(page);
  await expect(page.getByRole("button", { name: "Approve worker access" })).toBeDisabled();
  await attest(page);
  await selectTeam(page, "Platform reliability");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await attest(page);
  await page.getByRole("button", { name: "Approve worker access", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Worker access approved" })).toBeVisible();
  expect(broker.calls.filter(({ action }) => action === "approve")).toEqual([{ action: "approve", method: "POST", body: { requestId, comparison: "AAAA-BBBB", teamId: "otherteamfixture" } }]);
  await expect(page.locator(".worker-pairing-panel")).toContainText("otherteamfixture");
  await expect(page.getByRole("button", { name: "Approve worker access" })).toHaveCount(0);
  expect(broker.calls.every(({ action }) => ["pairing", "approve"].includes(action))).toBe(true);
  expect(external).toEqual([]);
  expect(await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }))).toEqual({ local: [], session: [] });
});

test("exact-run pairing shows the immutable CLI scope and approval does not send a replacement run", async ({ page }) => {
  const broker = await mockBroker(page, { context: { runId: "syntheticexactrun" } });
  await open(page);
  await expect(page.getByRole("heading", { name: "Exact run scope" })).toBeVisible();
  await expect(page.locator(".worker-pairing-panel")).toContainText("syntheticexactrun");
  await expect(page.getByText("An unavailable run never falls back to another request.", { exact: false })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /phrase and exact run ID/ })).not.toBeChecked();
  await approve(page);
  await expect(page.getByRole("heading", { name: "Worker access approved" })).toBeVisible();
  expect(broker.calls.filter(call => call.action === "approve")).toEqual([{ action: "approve", method: "POST", body: { requestId, comparison: "AAAA-BBBB", teamId: "teamfixture" } }]);
  expect(broker.calls.every(call => ["pairing", "approve"].includes(call.action))).toBe(true);
});

test("a changed exact scope after approval hides reviewed context and requires reconciliation", async ({ page }) => {
  const broker = await mockBroker(page, { context: { runId: "syntheticexactrun" } });
  await open(page); await selectTeam(page); await attest(page);
  broker.setContext({ runId: "syntheticother" });
  await page.getByRole("button", { name: "Approve worker access", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("may have taken effect");
  await expect(page.getByRole("heading", { name: "Exact run scope" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Worker access approved" })).toHaveCount(0);
  expect(broker.calls.filter(call => call.action === "approve")).toHaveLength(1);
});

test("workspace navigation opens an idle form, validates public IDs, and never preselects the sidebar team", async ({ page }) => {
  const broker = await mockBroker(page);
  await open(page, "worker", false);
  expect(broker.calls).toEqual([]);
  await page.getByRole("textbox", { name: "Pairing request ID" }).fill("not-a-request");
  await page.getByRole("button", { name: "Load pairing request" }).click();
  await expect(page.getByRole("alert")).toContainText("invalid");
  expect(broker.calls).toEqual([]);
  await page.getByRole("textbox", { name: "Pairing request ID" }).fill(requestId);
  await page.getByRole("button", { name: "Load pairing request" }).click();
  await expect(page.getByRole("combobox", { name: "Grant access to team" })).toHaveText("Choose a team explicitly");
  await page.getByRole("link", { name: "Workspaces", exact: true }).click();
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  await page.getByRole("link", { name: "Worker pairing", exact: true }).click();
  await page.getByRole("textbox", { name: "Pairing request ID" }).fill(requestId);
  await page.getByRole("button", { name: "Load pairing request" }).click();
  await expect(page.getByRole("combobox", { name: "Grant access to team" })).toHaveText("Choose a team explicitly");
});

test("viewer-only and no-team accounts see honest restrictions without approval controls", async ({ page }) => {
  const broker = await mockBroker(page);
  await open(page, "worker-viewer");
  await expect(page.getByText("No eligible teams.", { exact: false })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve worker access" })).toHaveCount(0);
  await open(page, "worker-empty");
  await expect(page.getByText("No teams are available", { exact: false })).toBeVisible();
  expect(broker.calls.every(({ method }) => method === "GET")).toBe(true);
});

for (const code of ["DISABLED", "PAIRING_UNAVAILABLE", "FORBIDDEN", "UNAUTHENTICATED", "BACKEND_UNAVAILABLE", "REAUTH_REQUIRED"]) {
  test(`safe ${code} context state hides stale details without automatic retries`, async ({ page }) => {
    const broker = await mockBroker(page, { readError: code });
    await open(page);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByText("AAAA-BBBB", { exact: true })).toHaveCount(0);
    expect(broker.calls).toHaveLength(1);
  });
}

test("expiry removes approval without recreating a request or polling", async ({ page }) => {
  await page.clock.install();
  const broker = await mockBroker(page, { context: { expiresAt: Date.now() + 120_000 } });
  await open(page);
  await selectTeam(page); await attest(page);
  await page.clock.fastForward(121_000);
  await expect(page.getByRole("heading", { name: "This request has expired" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve worker access" })).toHaveCount(0);
  expect(broker.calls).toHaveLength(1);
});

test("pending approval locks navigation and duplicate actions, then exposes same-session revocation", async ({ page }) => {
  const broker = await mockBroker(page, { holdApproval: true });
  await open(page); await approve(page);
  await expect(page.getByRole("link", { name: "Workspaces", exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Approve worker access" })).toBeDisabled();
  // Exercise the handler despite aria-disabled, rather than waiting for a disabled link to become actionable.
  await page.getByRole("link", { name: "Workspaces", exact: true }).click({ force: true });
  await expect(page.getByRole("heading", { name: "Worker pairing", exact: true })).toBeVisible();
  expect(broker.calls.filter(({ action }) => action === "approve")).toHaveLength(1);
  broker.release();
  await expect(page.getByRole("heading", { name: "Worker access approved" })).toBeVisible();
  await revokeDialog(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await expect(dialog).toContainText("does not guarantee stopping");
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Confirm revocation" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Revoke local access" })).toBeFocused();
  await revokeDialog(page);
  await page.getByRole("button", { name: "Confirm revocation" }).click();
  await expect(page.getByRole("heading", { name: "Local access revoked" })).toBeVisible();
  expect(broker.calls.filter(({ action }) => action === "revoke")).toHaveLength(1);
});

test("lost approval response cannot be replayed; explicit status reconciliation recovers revocation", async ({ page }) => {
  const broker = await mockBroker(page, { lostApproval: true });
  await open(page); await approve(page);
  await expect(page.getByRole("alert")).toContainText("may have taken effect");
  await expect(page.getByRole("link", { name: "Workspaces", exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Approve worker access" })).toHaveCount(0);
  await page.getByRole("button", { name: "Check pairing status" }).click();
  await expect(page.getByRole("heading", { name: "Worker access approved" })).toBeVisible();
  await revokeDialog(page);
  await page.getByRole("button", { name: "Confirm revocation" }).click();
  await expect(page.getByRole("heading", { name: "Local access revoked" })).toBeVisible();
  expect(broker.calls.filter(({ action }) => action === "approve")).toHaveLength(1);
});

test("lost revocation response reconciles closed status without claiming revocation success", async ({ page }) => {
  const broker = await mockBroker(page, { lostRevocation: true, context: { state: "redeemed", teamId: "teamfixture", accessExpiresAt: Date.now() + 300_000, expiresAt: Date.now() + 300_000 } });
  await open(page); await revokeDialog(page);
  await page.getByRole("button", { name: "Confirm revocation" }).click();
  await expect(page.getByRole("alert")).toContainText("may have taken effect");
  await page.getByRole("button", { name: "Check pairing status" }).click();
  await expect(page.getByRole("alert")).toContainText("expired or closed");
  await expect(page.getByRole("heading", { name: "Local access revoked" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Workspaces", exact: true })).not.toHaveAttribute("aria-disabled", "true");
  expect(broker.calls.filter(({ action }) => action === "revoke")).toHaveLength(1);
});

test("backend role denial clears reviewed context and never retries approval", async ({ page }) => {
  const broker = await mockBroker(page, { approveError: "FORBIDDEN" });
  await open(page); await approve(page);
  await expect(page.getByRole("alert")).toContainText("Access could not be confirmed");
  await expect(page.getByText("AAAA-BBBB", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  expect(broker.calls.filter(({ action }) => action === "approve")).toHaveLength(1);
});

test("membership and session loss discard review; late writes cannot resurrect old controls", async ({ page }) => {
  const broker = await mockBroker(page, { holdApproval: true });
  await open(page); await selectTeam(page); await attest(page);
  await page.getByRole("button", { name: "Simulate role demotion" }).click();
  await expect(page.getByText("No eligible teams.", { exact: false })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await open(page); await approve(page);
  await page.getByRole("button", { name: "Simulate session loss" }).click();
  await expect(page.getByRole("heading", { name: "Your session needs attention" })).toBeVisible();
  broker.release();
  await expect(page.getByRole("heading", { name: "Worker access approved" })).toHaveCount(0);
  await expect(page.getByText("AAAA-BBBB", { exact: true })).toHaveCount(0);
});

test("revocation remains available after membership loss without leaking prior team details", async ({ page }) => {
  await mockBroker(page, { context: { state: "redeemed", teamId: "teamfixture", accessExpiresAt: Date.now() + 300_000, expiresAt: Date.now() + 300_000 } });
  await open(page);
  await page.getByRole("button", { name: "Remove all memberships" }).click();
  await expect(page.getByText("Team details are hidden", { exact: false })).toBeVisible();
  await expect(page.locator(".worker-pairing-panel")).not.toContainText("Checkout engineering");
  await expect(page.getByRole("button", { name: "Revoke local access" })).toBeEnabled();
});

test("both themes retain keyboard team selection, readable scope, and no overflow at shipped sizes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockBroker(page, { context: { runId: "syntheticexactrun" } });
  const directory = ".impeccable/review/worker-pairing";
  await mkdir(directory, { recursive: true });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript((value) => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 1100 });
      await open(page);
      const dropdown = page.getByRole("combobox", { name: "Grant access to team" });
      await dropdown.focus(); await page.keyboard.press("Enter"); await page.keyboard.press("Home"); await page.keyboard.press("Enter");
      await expect(dropdown).toBeFocused();
      await attest(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.scrollTo(0, 0); });
      await page.screenshot({ path: `${directory}/${theme}-${width}.png`, fullPage: true, animations: "disabled" });
    }
  }
  expect(errors).toEqual([]);
});
