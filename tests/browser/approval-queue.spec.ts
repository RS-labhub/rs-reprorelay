import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const pendingId = "synthetic_approval_run_1";
const queuedId = "synthetic_queued_run_2";
async function openQueue(page: Page, scenario = "queue") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Approval queue", exact: true }).filter({ visible: true }).click();
}
async function review(page: Page, scenario = "queue", id = pendingId) {
  await openQueue(page, scenario);
  await page.getByRole("button", { name: `Review run ${id}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review run plan", exact: true })).toBeFocused();
  await expect(page.getByText(/This plan can’t be edited/)).toBeVisible();
}
async function queued(page: Page) {
  await page.getByRole("combobox", { name: "Queue status", exact: true }).click();
  await page.getByRole("option", { name: "Queued", exact: true }).click();
}
async function approveDialog(page: Page) {
  await page.getByRole("checkbox", { name: /I reviewed this exact origin/ }).check();
  await page.getByRole("button", { name: "Approve and queue", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Approve this immutable plan?", exact: true })).toBeVisible();
}
async function syntheticEvent(page: Page, testId: string) {
  // Simulate independent backend events even while the native modal makes its fixture controls inert.
  await page.getByTestId(testId).evaluate((button: HTMLButtonElement) => button.click());
}

test("members browse only the selected team's bounded pending/queued window without fake totals", async ({ page }) => {
  await openQueue(page, "queue-truncated");
  await expect(page.getByRole("heading", { name: "Approval queue", exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Pending queue runs", exact: true })).toContainText(pendingId);
  await expect(page.getByText(/Showing \d+ runs?, oldest first/)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Only the oldest 50 runs" })).toContainText("open its report in Reports");
  await queued(page);
  await expect(page.getByRole("list", { name: "Pending queue runs", exact: true })).toContainText(queuedId);
  await expect(page.getByRole("list", { name: "Pending queue runs", exact: true })).not.toContainText(pendingId);
  await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("0");
});

test("independent admins inspect the exact immutable snapshot, attest, then explicitly confirm approval", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await review(page, "queue-admin");
  await expect(page.locator(".queue-context")).toContainText("Participant 1");
  await expect(page.locator(".queue-review")).not.toContainText("user_requester");
  await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true }).getByRole("listitem").first()).toContainText("Click");
  await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true })).toContainText('[data-testid="total"]');
  await expect(page.locator(".expected-text pre")).toHaveText("$78");
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toBeDisabled();
  await approveDialog(page);
  const dialog = page.getByRole("dialog", { name: "Approve this immutable plan?" });
  await expect(dialog).toContainText("may claim it immediately");
  await expect(dialog).toContainText(pendingId);
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("0");
  await dialog.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Run approved and queued" })).toBeVisible();
  await expect(page.locator(".queue-context")).toContainText("Queued");
  await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("1");
  expect(JSON.parse(await page.getByLabel("Last synthetic queue decision", { exact: true }).textContent() ?? "{}")).toEqual({ decision: "approve", runId: pendingId });
  await expect(page.getByRole("button", { name: /Start browser|Execute run|Pair worker|Claim run/ })).toHaveCount(0);
  expect(external).toEqual([]);
});

test("self-approval remains unavailable even to an owner while allowed cancellation is explicit", async ({ page }) => {
  await review(page, "queue-self");
  await expect(page.getByText("You requested this run.", { exact: false })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel run", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("If a worker claims it first");
  await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This run has left the pending queue" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Run cancelled before claim" })).toBeVisible();
  await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("1");
});

test("viewers and developers inspect plans but cannot approve or cancel", async ({ page }) => {
  for (const scenario of ["queue-viewer", "queue-developer"]) {
    await review(page, scenario);
    await expect(page.getByText("You can view plans here.", { exact: false })).toContainText("Only admins and owners can approve or cancel runs");
    await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Approve and queue|Cancel run/ })).toHaveCount(0);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("0");
  }
});

test("queued runs cannot be reapproved and cancellation does not claim to stop running browsers", async ({ page }) => {
  await openQueue(page);
  await queued(page);
  await page.getByRole("button", { name: `Review run ${queuedId}`, exact: true }).click();
  await expect(page.locator(".queue-context")).toContainText("Participant 2");
  await expect(page.locator(".queue-review")).not.toContainText(/user_requester|user_independentAdmin/);
  await expect(page.getByText("This run is already queued.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel run", exact: true }).click();
  await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This run has left the pending queue" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel run", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to queue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Approval queue", exact: true })).toBeFocused();
  await expect(page.getByRole("heading", { name: "No queued runs in this view", exact: true })).toBeVisible();
});

test("disabled or invalid contexts deny approval but keep eligible administrative cancellation", async ({ page }) => {
  for (const scenario of ["queue-disabled", "queue-invalid"]) {
    await review(page, scenario);
    await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toBeDisabled();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    if (scenario === "queue-invalid") {
      await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true })).toHaveCount(0);
      await expect(page.getByText("Plan details are hidden", { exact: false })).toBeVisible();
    } else await expect(page.getByText("The target is disabled.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Cancel run", exact: true }).click();
    await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
    await expect(page.getByRole("heading", { name: "This run has left the pending queue" })).toBeVisible();
  }
});

test("review context and target changes discard the checkbox and close obsolete confirmations", async ({ page }) => {
  await review(page);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Replace synthetic review context" }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.locator(".expected-text pre")).toHaveText("$79");
  await approveDialog(page);
  await syntheticEvent(page, "disable-queue-target");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Enable queue target" }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("0");
});

test("an independently claimed or otherwise removed run hides its old plan and cannot be cancelled", async ({ page }) => {
  await review(page);
  await approveDialog(page);
  await syntheticEvent(page, "remove-queue-run");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByRole("heading", { name: "This run has left the pending queue" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Reviewed plan actions", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Approve and queue|Cancel run/ })).toHaveCount(0);
  await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("0");
});

test("pending approval and cancellation prevent duplicate decisions, Escape cancellation and navigation", async ({ page }) => {
  for (const decision of ["approve", "cancel"] as const) {
    await review(page, `queue-${decision}-pending`);
    if (decision === "approve") await approveDialog(page);
    else await page.getByRole("button", { name: "Cancel run", exact: true }).click();
    await page.getByRole("button", { name: decision === "approve" ? "Confirm approval" : "Confirm cancellation", exact: true }).dblclick();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: decision === "approve" ? "Approving run…" : "Cancelling run…", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expect(page.locator("#desktop-team")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Back to queue", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("1");
    await syntheticEvent(page, "resolve-queue-decision");
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: decision === "approve" ? "Run approved and queued" : "Run cancelled before claim" })).toBeVisible();
    await expect(page.locator("#desktop-team")).toBeEnabled();
  }
});

test("stale state, disabled target and independent-approval denials are sanitized and require reconciliation", async ({ page }) => {
  for (const [scenario, message] of [["queue-approve-stale", "This run changed state"], ["queue-approve-disabled-error", "target is unavailable or disabled"], ["queue-approve-self-error", "A different admin or owner must approve"]]) {
    await review(page, scenario);
    await approveDialog(page);
    await page.getByRole("button", { name: "Confirm approval", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.getByRole("link", { name: "Reload workspace" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Cancel run", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("1");
  }
  await review(page, "queue-cancel-stale");
  await page.getByRole("button", { name: "Cancel run", exact: true }).click();
  await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("This run changed state");
});

test("unknown results lock further decisions and lost authorization hides all cached queue records", async ({ page }) => {
  for (const scenario of ["queue-approve-failed", "queue-approve-denied"]) {
    await review(page, scenario);
    await approveDialog(page);
    await page.getByRole("button", { name: "Confirm approval", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(scenario === "queue-approve-denied" ? "Queue records are hidden" : "The change was not confirmed");
    await expect(page.getByRole("link", { name: "Reload workspace" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("raw provider payload");
    await expect(page.locator("#desktop-team")).toBeDisabled();
    await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("1");
    if (scenario === "queue-approve-denied") await expect(page.locator(".queue-review")).toHaveCount(0);
    else await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toBeDisabled();
  }
});

test("queue loading, missing-backend, empty and foreign-team contexts stay honest and fail closed", async ({ page }) => {
  await openQueue(page, "queue-loading");
  await expect(page.getByRole("status").filter({ hasText: "Loading pending runs" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Queue status", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Review run/ })).toHaveCount(0);
  await openQueue(page, "queue-empty");
  await expect(page.getByRole("heading", { name: "No runs awaiting approval", exact: true })).toBeVisible();
  await queued(page);
  await expect(page.getByRole("heading", { name: "No queued runs in this view", exact: true })).toBeVisible();
  for (const scenario of ["queue-unavailable", "queue-wrong-team"]) {
    await openQueue(page, scenario);
    await expect(page.getByRole("heading", { name: "Approval queue unavailable", exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Pending queue runs", exact: true })).toHaveCount(0);
    await expect(page.getByText("Synthetic discount approval", { exact: true })).toHaveCount(0);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Check your connection and reload the workspace");
    await expect(alert).toContainText("Reloading won’t approve, cancel or start a run");
    await expect(alert).not.toContainText(/operator|Convex|backend/i);
    await expect(alert.getByRole("link", { name: "Reload workspace" })).toHaveAttribute("href", "/app");
  }
});

test("team/role/session changes discard review state and late decisions cannot restore old records", async ({ page }) => {
  await review(page);
  await page.getByRole("checkbox").check();
  await page.locator("#desktop-team").click();
  await page.getByRole("option").filter({ hasText: "Checkout engineering" }).click();
  await expect(page.locator(".queue-review")).toHaveCount(0);
  await review(page);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Simulate role demotion" }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toHaveCount(0);
  await review(page);
  await page.getByRole("button", { name: "Simulate session loss" }).click();
  await expect(page.getByRole("link", { name: "Approval queue", exact: true })).toHaveCount(0);
  await expect(page.locator(".queue-review")).toHaveCount(0);
  await review(page, "queue-approve-pending");
  await approveDialog(page);
  await page.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await page.getByRole("button", { name: "Remove all memberships", includeHidden: true }).evaluate((button: HTMLButtonElement) => button.click());
  await syntheticEvent(page, "resolve-queue-decision");
  await expect(page.getByRole("heading", { name: "No teams yet", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Run approved and queued" })).toHaveCount(0);
});

test("confirmation cancellation and keyboard wrapping preserve focus without sending a decision", async ({ page }) => {
  await review(page);
  const approve = page.getByRole("button", { name: "Approve and queue", exact: true });
  await approveDialog(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Confirm approval", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Keep unchanged" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(approve).toBeFocused();
  await expect(page.getByLabel("Queue mutation count", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Back to queue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Approval queue", exact: true })).toBeFocused();
});

test("queue list, immutable review and confirmation work at desktop/tablet/mobile widths in both themes", async ({ page }) => {
  test.setTimeout(90000);
  await mkdir(".impeccable/review/queue", { recursive: true });
  const pageErrors: string[] = [];
  const external: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await openQueue(page);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `.impeccable/review/queue/list-${theme}-${width}.png`, fullPage: true });
      await page.getByRole("combobox", { name: "Queue status", exact: true }).press("Enter");
      await expect(page.getByRole("option", { name: "Awaiting approval", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: `Review run ${pendingId}`, exact: true }).click();
      await expect(page.getByRole("heading", { name: "Review run plan", exact: true })).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `.impeccable/review/queue/review-${theme}-${width}.png`, fullPage: true });
      await approveDialog(page);
      await expect(page.getByRole("dialog").getByRole("button", { name: "Keep unchanged" })).toBeFocused();
      await page.screenshot({ path: `.impeccable/review/queue/confirm-${theme}-${width}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Approve and queue", exact: true })).toBeFocused();
    }
  }
  expect(pageErrors).toEqual([]);
  expect(external).toEqual([]);
  await writeFile(".impeccable/review/queue/metrics.json", JSON.stringify({ source: "Synthetic queue fixture, not live identities", widths: [1440, 1024, 390, 320], themes: ["light", "dark"], pageErrors, externalRequests: external }, null, 2));
});
