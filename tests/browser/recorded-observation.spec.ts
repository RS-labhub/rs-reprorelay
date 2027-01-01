import { expect, test, type Page, type Route } from "@playwright/test";
import { record } from "../fixtures/runs";
import type { Id } from "../../convex/_generated/dataModel";
import { observationSnapshot, observationRecordSnapshot, observationViewSchema } from "../../src/lib/domain/recorded-observation";
import { summarizeRecordedRun } from "../../src/lib/domain/workflow-contracts";
import { observationDocument } from "../fixtures/run-document";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const endpoint = "**/api/workspace/observation?*";
const summary = (page: Page) => page.getByRole("status").filter({ hasText: /^Recorded summary:/ });

function reply(route: Route) {
  const runId = new URL(route.request().url()).searchParams.get("runId")!;
  const code = runId === "synthetic_cleanup" ? "cleanup_failed" : runId === "synthetic_expiry" ? "lease_expired" : "execution_failed";
  const status = ["synthetic_execution", "synthetic_cleanup", "synthetic_expiry"].includes(runId) ? "failed" : "completed";
  const inspection = record(runId, status, { teamId: "syntheticrunteam" as Id<"teams">, passed: runId === "synthetic_passed", failureCode: code }).run;
  const view = observationViewSchema.parse(inspection);
  return { state: "ready", teamId: view.teamId, runId, membershipId: "synthetic_summary_member", source: observationSnapshot(view), recordSource: observationRecordSnapshot(observationDocument(inspection)), summary: summarizeRecordedRun(status === "completed" ? { version: 1, status, plan: view.plan, result: { assertions: view.observation.assertions } } : { version: 1, status, plan: view.plan, failureCode: code }) };
}
async function open(page: Page) {
  await page.goto(`${base}?scenario=runs`);
  await page.getByRole("button", { name: "Open Checkout engineering workspace", exact: true }).click();
  await page.getByRole("link", { name: "Runs", exact: true }).click();
}
async function inspect(page: Page, id = "synthetic_mismatch") {
  await page.getByRole("button", { name: `Inspect run ${id}`, exact: true }).click();
}
async function noWrites(page: Page) {
  await expect(page.getByLabel("Run mutation count", { exact: true })).toHaveText("0");
  await expect(page.getByRole("button", { name: /Claim run|Retry run|Start browser|Apply patch/ })).toHaveCount(0);
}

test("existing Run details consumes bounded action-aligned summaries without changing its saved outcome", async ({ page }) => {
  let calls = 0; const external: string[] = []; const errors: string[] = [];
  page.on("request", request => { if (!request.url().startsWith(base)) external.push(request.url()); });
  page.on("pageerror", error => errors.push(error.message));
  await page.route(endpoint, async route => { calls++; await route.fulfill({ json: reply(route) }); });
  await open(page); await inspect(page);
  await expect(summary(page)).toHaveText("Recorded summary: 1 of 2 assertions passed; 1 mismatched.");
  await expect(page.getByRole("region", { name: "Run outcome" })).toContainText("Assertion mismatch");
  await expect(page.getByRole("list", { name: "Run plan observations" })).toContainText("Mismatch");
  await page.getByText("Run identifiers and attribution", { exact: true }).click();
  await expect(summary(page)).toBeVisible(); expect(calls).toBe(1);
  await noWrites(page); expect(external).toEqual([]); expect(errors).toEqual([]);
});

test("passing, execution, cleanup and recorded expiry summaries remain distinct", async ({ page }) => {
  await page.route(endpoint, async route => route.fulfill({ json: reply(route) }));
  await open(page); await inspect(page, "synthetic_passed");
  await expect(summary(page)).toContainText("2 of 2 assertions passed; 0 mismatched");
  await expect(page.getByRole("region", { name: "Run outcome" })).toContainText("This alone does not verify a fix");
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await page.getByRole("combobox", { name: "Run status", exact: true }).click();
  await page.getByRole("option", { name: "Failed", exact: true }).click();
  for (const [id, label] of [["synthetic_execution", "Execution failed"], ["synthetic_cleanup", "Cleanup failed"], ["synthetic_expiry", "Lease expired (recorded)"]]) {
    await inspect(page, id); await expect(summary(page)).toContainText(label);
    await expect(summary(page)).toContainText("Complete assertion results are unavailable");
    await noWrites(page); await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  }
});

for (const problem of ["workflow", "snapshot", "assertions", "membership", "status"] as const) {
  test(`summary ${problem} failure leaves terminal assertions unchanged and never retries`, async ({ page }) => {
    let calls = 0;
    await page.route(endpoint, async route => {
      calls++; const output = reply(route);
      if (problem === "workflow") return route.fulfill({ status: 503, json: { state: "unavailable", private: "Synthetic provider detail" } });
      if (problem === "snapshot") output.source = "stale";
      if (problem === "membership") output.membershipId = "foreignmember";
      if (problem === "status") Object.assign(output.summary, { status: "verified" });
      if (problem === "assertions") Object.assign(output.summary, { assertions: [{ step: 1, passed: true }, { step: 2, passed: false }] });
      await route.fulfill({ json: output });
    });
    await open(page); await inspect(page);
    await expect(page.getByRole("status").filter({ hasText: /^Recorded summary unavailable/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Run outcome" })).toContainText("Assertion mismatch");
    await expect(page.getByRole("list", { name: "Run plan observations" })).toContainText("Mismatch");
    await expect(page.locator("body")).not.toContainText("Synthetic provider detail");
    expect(calls).toBe(1); await noWrites(page);
  });
}

for (const control of ["Simulate cleanup failure transition", "Simulate detail error", "Simulate detail loading", "Simulate role demotion", "Remove all memberships", "Simulate session loss", "Simulate connection loss", "Replace summary membership", "Deny summary membership read", "Pause summary membership read", "Change summary report reference"]) {
  test(`discards late summaries after ${control.toLowerCase()}`, async ({ page }) => {
    const pending: { route: Route; output: ReturnType<typeof reply> }[] = [];
    await page.route(endpoint, async route => { pending.push({ route, output: reply(route) }); });
    await open(page); await inspect(page);
    await expect.poll(() => pending.length).toBe(1);
    await page.getByRole("button", { name: control, exact: true }).click();
    for (const { route, output } of [...pending]) await route.fulfill({ json: output }).catch(() => {});
    await expect(summary(page)).toHaveCount(0); await noWrites(page);
  });
}

test("roster-read failure immediately removes an already displayed summary", async ({ page }) => {
  await page.route(endpoint, async route => route.fulfill({ json: reply(route) }));
  await open(page); await inspect(page); await expect(summary(page)).toBeVisible();
  await page.getByRole("button", { name: "Deny summary membership read", exact: true }).click();
  await expect(summary(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Run outcome" })).toContainText("Assertion mismatch"); await noWrites(page);
});

test("a record change removes an already displayed summary and rejects an old response", async ({ page }) => {
  await page.route(endpoint, async route => route.fulfill({ json: reply(route) }));
  await open(page); await inspect(page); await expect(summary(page)).toBeVisible();
  await page.getByRole("button", { name: "Simulate cleanup failure transition", exact: true }).click();
  await expect(summary(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /^Recorded summary unavailable/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Run outcome" })).toContainText("Cleanup failed"); await noWrites(page);
});

test("a relationship change with identical visible text removes the old summary", async ({ page }) => {
  await page.route(endpoint, async route => route.fulfill({ json: reply(route) }));
  await open(page); await inspect(page); await expect(summary(page)).toBeVisible();
  await page.getByRole("button", { name: "Change summary report reference", exact: true }).click();
  await expect(summary(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /^Recorded summary unavailable/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Run outcome" })).toContainText("Assertion mismatch"); await noWrites(page);
});

test("switching teams discards the previous team's late summary", async ({ page }) => {
  let pending: Route | undefined;
  await page.route(endpoint, async route => { pending = route; });
  await open(page); await inspect(page); await expect.poll(() => Boolean(pending)).toBe(true);
  await page.getByRole("combobox", { name: "Current team", exact: true }).click();
  await page.getByRole("option", { name: "Platform reliability", exact: true }).click();
  await pending!.fulfill({ json: reply(pending!) }).catch(() => {});
  await expect(summary(page)).toHaveCount(0); await expect(page.getByRole("heading", { name: "Run details", exact: true })).toHaveCount(0); await noWrites(page);
});

test("browser deadline discards a stalled or late summary without a second request", async ({ page }) => {
  let pending: Route | undefined; let calls = 0;
  await page.route(endpoint, async route => { pending = route; calls++; });
  await open(page); await page.clock.install(); await inspect(page);
  await expect.poll(() => calls).toBe(1);
  await page.clock.fastForward(10_001);
  await expect(page.getByRole("status").filter({ hasText: /^Recorded summary unavailable/ })).toBeVisible();
  await pending!.fulfill({ json: reply(pending!) }).catch(() => {});
  await expect(summary(page)).toHaveCount(0); expect(calls).toBe(1); await noWrites(page);
});

test("nonterminal records never invoke the observation endpoint", async ({ page }) => {
  let calls = 0;
  await page.route(endpoint, async route => { calls++; await route.fulfill({ status: 503 }); });
  await open(page);
  await page.getByRole("combobox", { name: "Run status", exact: true }).click();
  await page.getByRole("option", { name: "Running", exact: true }).click();
  await inspect(page, "synthetic_running");
  await expect(page.getByRole("region", { name: "Run outcome" })).toContainText("No assertion result recorded");
  await expect(summary(page)).toHaveCount(0); expect(calls).toBe(0); await noWrites(page);
});
