import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
async function openRuns(page: Page, scenario = "runs") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Checkout engineering workspace", exact: true }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Runs", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Runs", exact: true })).toBeVisible();
}
async function filter(page: Page, label: string) {
  await page.getByRole("combobox", { name: "Run status", exact: true }).click();
  await page.getByRole("option", { name: label, exact: true }).click();
}
async function inspect(page: Page, id = "synthetic_mismatch") {
  await page.getByRole("button", { name: `Inspect run ${id}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Run details", exact: true })).toBeFocused();
}
async function noWrites(page: Page) {
  await expect(page.getByLabel("Run mutation count", { exact: true })).toHaveText("0");
  await expect(page.getByRole("button", { name: /Approve and queue|Cancel run|Expire lease|Retry run|Start browser|Claim run|Apply patch/ })).toHaveCount(0);
}

test("members inspect immutable action-aligned mismatches separately from lifecycle without executing", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await openRuns(page);
  await expect(page.getByRole("combobox", { name: "Run status" })).toHaveText("Completed");
  await expect(page.getByRole("list", { name: "Team runs" })).toContainText("Status: Completed");
  await inspect(page);
  await expect(page.getByRole("status").filter({ hasText: "Assertion mismatch" })).toBeVisible();
  const outcome = page.getByRole("region", { name: "Run outcome", exact: true });
  await expect(outcome.getByRole("list", { name: "Unmet expectations" }).getByRole("listitem")).toHaveCount(1);
  await expect(outcome).toContainText("Step 2: text did not match");
  await expect(outcome.locator("pre")).toHaveText("$78");
  for (const label of ["Observed text", "Images in assertion results"]) await expect(outcome.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd")).toHaveText("Not recorded");
  await expect(outcome.locator(".run-next-action")).toContainText("Next: review");
  expect(await outcome.evaluate(element => [".report-description", ".evidence-section", ".queue-context", "details", "#run-actions-heading", "#run-timeline-heading"].every(selector => {
    const later = document.querySelector(selector);
    return later && Boolean(element.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
  }))).toBe(true);
  const actions = page.getByRole("list", { name: "Run plan observations" }).getByRole("listitem");
  await expect(actions).toHaveCount(3);
  await expect(actions.nth(0)).toContainText("Action 1");
  await expect(actions.nth(0)).toContainText("No individual click outcome recorded.");
  await expect(actions.nth(1)).toContainText("Action 2");
  await expect(actions.nth(1)).toContainText("Mismatch");
  await expect(actions.nth(1).locator("pre")).toHaveText("$78");
  await expect(actions.nth(2)).toContainText("Passed");
  await expect(actions.nth(2).locator("pre")).toHaveText("$0");
  await expect(page.locator(".report-description")).toContainText("<b>not HTML</b>");
  await expect(page.locator(".report-description b")).toHaveCount(0);
  const events = page.getByRole("list", { name: "Recorded run events" }).getByRole("listitem");
  await expect(events).toHaveCount(4);
  await expect(events.first()).toContainText("Run requested");
  await expect(events.last()).toContainText("Run completed");
  await expect(events.first()).toContainText("Participant 1");
  await expect(events.last()).toContainText("Participant 2");
  await page.getByText("Run identifiers and attribution", { exact: true }).click();
  const attribution = page.locator("details").filter({ has: page.getByText("Run identifiers and attribution", { exact: true }) });
  for (const [label, value] of [["Requested by", "Participant 1"], ["Approved by", "Participant 2"], ["Picked up by", "Participant 3"]]) {
    await expect(attribution.locator("div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd")).toHaveText(value);
  }
  await expect(page.locator(".settings-region")).not.toContainText(/user_(requester|admin|worker)_synthetic/);
  await expect(page.getByText("Participant numbers apply only to this run and do not indicate current team access.", { exact: true })).toBeVisible();
  await expect(page.getByText("An assertion mismatch is separate from an execution or cleanup failure.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: /Download screenshot|View screenshot|Public evidence/ })).toHaveCount(0);
  await noWrites(page);
  expect(external).toEqual([]);
});

test("passing assertions are not labeled a verified fix and invalid joined observations are unavailable", async ({ page }) => {
  await openRuns(page); await inspect(page, "synthetic_passed");
  await expect(page.getByRole("status").filter({ hasText: "Assertions passed" })).toBeVisible();
  await expect(page.getByText("This alone does not verify a fix", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Runs", exact: true })).toBeFocused();
  await inspect(page, "synthetic_unavailable");
  await expect(page.getByRole("status").filter({ hasText: "Observation unavailable" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Run plan observations" })).toHaveCount(0);
  await expect(page.getByText("Plan and assertion details are hidden", { exact: false })).toBeVisible();
  await noWrites(page);
});

test("execution, cleanup and recorded expiry failures retain distinct explanations without retry controls", async ({ page }) => {
  await openRuns(page); await filter(page, "Failed");
  for (const [id, label, explanation] of [["synthetic_execution", "Execution failed", "execution failure"], ["synthetic_cleanup", "Cleanup failed", "check whether the remote browser is still running"], ["synthetic_expiry", "Lease expired (recorded)", "does not confirm that the remote browser stopped"]]) {
    await inspect(page, id);
    await expect(page.getByRole("status").filter({ hasText: label })).toBeVisible();
    await expect(page.locator(".run-observation")).toContainText(explanation);
    await expect(page.getByRole("list", { name: "Run plan observations" }).locator(".run-outcome").getByText("Not recorded", { exact: true })).toHaveCount(2);
    const outcome = page.getByRole("region", { name: "Run outcome", exact: true });
    await expect(outcome.getByRole("list", { name: "Unmet expectations" })).toHaveCount(0);
    await expect(outcome.locator("dl > div").filter({ has: page.getByText("Failure step", { exact: true }) }).locator("dd")).toHaveText("Not recorded");
    await expect(outcome).toContainText("Missing assertion results do not establish a product mismatch");
    await expect(outcome.locator(".run-next-action")).toContainText("review the failure and browser cleanup");
    await noWrites(page);
    await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  }
});

test("outcome preserves all unmet steps and literal expected text without collecting observed text or images", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await openRuns(page, "runs-multiple-mismatches"); await inspect(page);
  const outcome = page.getByRole("region", { name: "Run outcome", exact: true });
  const unmet = outcome.getByRole("list", { name: "Unmet expectations" }).getByRole("listitem");
  await expect(unmet).toHaveCount(2);
  await expect(unmet.nth(0)).toContainText("Step 2");
  expect(await unmet.nth(0).locator("pre").textContent()).toBe("  Navigation\n  <strong>still closed</strong>  ");
  await expect(unmet.locator("strong strong")).toHaveCount(0);
  await expect(unmet.nth(0).locator("pre strong")).toHaveCount(0);
  await expect(unmet.nth(1)).toContainText("Step 3");
  await expect(unmet.nth(1).locator("pre")).toHaveText("NavigationReady".repeat(18));
  await expect(page.getByRole("list", { name: "Run plan observations" }).locator("dl > div").filter({ has: page.getByText("Click result", { exact: true }) }).locator("dd")).toHaveText("Not recorded");
  await expect(outcome.locator("img, canvas")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await noWrites(page);
});

test("elapsed client lease time warns without manufacturing a persisted expiry or failure", async ({ page }) => {
  await page.clock.install();
  await openRuns(page); await filter(page, "Running"); await inspect(page, "synthetic_elapsed");
  await expect(page.locator(".run-lease-note")).toContainText("The run time limit has passed on this device");
  await expect(page.getByText("Running", { exact: true })).toBeVisible();
  await expect(page.getByText("Lease expiry recorded", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to runs" }).click();
  await inspect(page, "synthetic_running");
  await expect(page.locator(".run-lease-note")).toContainText("The time limit shown here is advisory");
  await page.clock.fastForward(301_000);
  await expect(page.locator(".run-lease-note")).toContainText("The run time limit has passed on this device");
  await expect(page.getByText("Running", { exact: true })).toBeVisible();
  await noWrites(page);
});

test("all lifecycle filters and viewer inspection remain read-only with no fabricated totals", async ({ page }) => {
  await openRuns(page, "runs-viewer");
  for (const label of ["Awaiting approval", "Queued", "Running", "Completed", "Failed", "Cancelled"]) {
    await filter(page, label);
    await expect(page.getByRole("list", { name: "Team runs" })).toBeVisible();
    await expect(page.getByText("Recent runs only; this is not the team's total.", { exact: false })).toBeVisible();
    await noWrites(page);
  }
  await filter(page, "Awaiting approval");
  await inspect(page, "synthetic_pending");
  await page.getByText("Run identifiers and attribution", { exact: true }).click();
  const attribution = page.locator("details").filter({ has: page.getByText("Run identifiers and attribution", { exact: true }) });
  await expect(attribution.getByText("Participant 1", { exact: true })).toBeVisible();
  await expect(attribution.getByText("Not recorded", { exact: true })).toHaveCount(2);
  await expect(attribution).not.toContainText(/user_/);
  await page.getByRole("button", { name: "Back to runs", exact: true }).click();
  await filter(page, "Cancelled");
  await inspect(page, "synthetic_cancelled");
  await expect(page.getByText("Run cancelled", { exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "No assertion result recorded" })).toBeVisible();
});

test("Needs attention combines four recorded issue types and opens the exact run without writes", async ({ page }) => {
  await openRuns(page, "runs-viewer");
  await filter(page, "Needs attention");
  const issues = page.getByRole("list", { name: "Runs needing attention" });
  await expect(issues.getByRole("listitem")).toHaveCount(4);
  for (const label of ["Assertion mismatch", "Execution failed", "Cleanup failed", "Lease expired (recorded)"]) await expect(issues).toContainText(label);
  await expect(issues).not.toContainText(/synthetic_passed|synthetic_unavailable|synthetic_elapsed|synthetic_cancelled/);
  await expect(issues.getByRole("listitem").first()).toContainText("Synthetic checkout");
  await expect(issues.getByRole("listitem").first().locator("time")).toHaveCount(2);
  await expect(page.getByText(/newest 50 completed and 50 failed requests/)).toBeVisible();
  await inspect(page, "synthetic_cleanup");
  await expect(page.locator(".run-observation")).toContainText("Cleanup failed");
  await page.getByRole("button", { name: "Back to runs" }).click();
  await expect(page.getByRole("combobox", { name: "Run status" })).toHaveText("Needs attention");
  await expect(issues.getByRole("listitem")).toHaveCount(4);
  await page.getByRole("button", { name: "Simulate history error" }).click();
  await expect(issues).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("Run inspection unavailable");
  await noWrites(page);
});

test("empty and truncated attention windows do not assert that all team runs passed", async ({ page }) => {
  await openRuns(page, "runs-empty");
  await filter(page, "Needs attention");
  await expect(page.getByRole("heading", { name: "No recorded issues in this window" })).toBeVisible();
  await expect(page.getByText(/does not establish that all runs passed/)).toBeVisible();
  await openRuns(page, "runs-truncated");
  await filter(page, "Needs attention");
  await expect(page.getByRole("status").filter({ hasText: "Older issues may be missing" })).toBeVisible();
  await noWrites(page);
});

test("bounded list/timeline windows and missing events are disclosed without invented milestones", async ({ page }) => {
  await openRuns(page, "runs-truncated");
  await expect(page.getByRole("status").filter({ hasText: "Only the newest 50 requests" })).toBeVisible();
  await inspect(page);
  await expect(page.getByRole("status").filter({ hasText: "Older event records exist" })).toBeVisible();
  await expect(page.getByText("Some event records could not be displayed.", { exact: false })).toBeVisible();
  await openRuns(page, "runs-no-events"); await inspect(page);
  await expect(page.getByRole("list", { name: "Recorded run events" })).toHaveCount(0);
  await expect(page.getByText("No timeline entries have been inferred from its current status.", { exact: false })).toBeVisible();
});

test("missing functions, loading, empty and foreign-team list states fail closed without raw errors", async ({ page }) => {
  for (const scenario of ["runs-missing", "runs-foreign-list"]) {
    await openRuns(page, scenario);
    await expect(page.getByRole("alert")).toContainText("Run inspection unavailable");
    await expect(page.getByRole("list", { name: "Team runs" })).toHaveCount(0);
    await expect(page.getByText("Synthetic raw provider payload", { exact: false })).toHaveCount(0);
  }
  await openRuns(page, "runs-loading");
  await expect(page.getByRole("status").filter({ hasText: "Loading recent runs with this status" })).toBeVisible();
  await openRuns(page, "runs-empty");
  await expect(page.getByRole("heading", { name: "No runs in this view" })).toBeVisible();
  await noWrites(page);
});

test("missing/denied/foreign detail and query-loading states never expose a cached plan", async ({ page }) => {
  for (const scenario of ["runs-detail-missing", "runs-foreign-detail"]) {
    await openRuns(page, scenario); await inspect(page);
    await expect(page.getByRole("alert")).toContainText("Run inspection unavailable");
    await expect(page.getByRole("list", { name: "Run plan observations" })).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Recorded run events" })).toHaveCount(0);
  }
  await openRuns(page, "runs-detail-loading"); await inspect(page);
  await expect(page.getByRole("status").filter({ hasText: "Loading this run" })).toBeVisible();
  await noWrites(page);
});

test("the actual connected subscription discards cached details on errors and loading, then recovers", async ({ page }) => {
  await openRuns(page); await inspect(page);
  await page.getByRole("button", { name: "Simulate detail error", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Run inspection unavailable");
  await expect(page.getByRole("list", { name: "Run plan observations" })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore run subscriptions" }).click();
  await expect(page.getByRole("list", { name: "Run plan observations" })).toBeVisible();
  await page.getByRole("button", { name: "Simulate detail loading" }).click();
  await expect(page.getByRole("list", { name: "Run plan observations" })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore run subscriptions" }).click();
  await expect(page.getByRole("list", { name: "Run plan observations" })).toBeVisible();
  await page.getByRole("button", { name: "Back to runs" }).click();
  await page.getByRole("button", { name: "Simulate history error" }).click();
  await expect(page.getByRole("list", { name: "Team runs" })).toHaveCount(0);
  await noWrites(page);
});

test("an inspected run can change lifecycle without stale assertions or being lost from the detail view", async ({ page }) => {
  await openRuns(page); await inspect(page);
  await page.getByRole("button", { name: "Simulate cleanup failure transition" }).click();
  await expect(page.getByRole("heading", { name: "Run details", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Cleanup failed" })).toBeVisible();
  await expect(page.getByText("Mismatch", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to runs" }).click();
  await expect(page.getByRole("button", { name: "Inspect run synthetic_mismatch", exact: true })).toHaveCount(0);
  await noWrites(page);
});

test("team, role, membership, session and connection changes remove prior inspected context", async ({ page }) => {
  for (const control of ["Simulate role demotion", "Remove all memberships", "Simulate session loss", "Simulate connection loss"]) {
    await openRuns(page); await inspect(page);
    await page.getByRole("button", { name: control, exact: true }).click();
    await expect(page.getByRole("list", { name: "Run plan observations" })).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Recorded run events" })).toHaveCount(0);
  }
  await openRuns(page); await inspect(page);
  await page.getByRole("combobox", { name: "Current team" }).click();
  await page.getByRole("option", { name: "Platform reliability", exact: true }).click();
  await page.getByRole("link", { name: "Runs", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No runs in this view" })).toBeVisible();
  await expect(page.getByText("synthetic_mismatch", { exact: true })).toHaveCount(0);
});

test("both-theme runs and timeline layouts preserve keyboard focus and contrast at shipped widths", async ({ page }) => {
  test.setTimeout(60_000);
  const directory = ".impeccable/review/runs";
  await mkdir(directory, { recursive: true });
  const errors: string[] = [];
  const contrast: { theme: string; foreground: string; background: string; ratio: number }[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript((value) => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await openRuns(page);
      const dropdown = page.getByRole("combobox", { name: "Run status" });
      await dropdown.focus(); await page.keyboard.press("Space"); await page.keyboard.press("Escape");
      await expect(dropdown).toBeFocused();
      if (width === 1440) {
        const pairs = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          const luminance = (token: string) => {
            const value = style.getPropertyValue(`--${token}`).trim().replace("#", "");
            const rgb = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255).map((number) => number <= .04045 ? number / 12.92 : ((number + .055) / 1.055) ** 2.4);
            return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
          };
          return [["ink", "surface"], ["ink-secondary", "surface"], ["success", "surface"], ["warning", "surface"], ["danger", "surface"], ["warning", "warning-soft"]].map(([foreground, background]) => ({ foreground, background, ratio: (Math.max(luminance(foreground), luminance(background)) + .05) / (Math.min(luminance(foreground), luminance(background)) + .05) }));
        });
        contrast.push(...pairs.map((pair) => ({ theme, ...pair })));
      }
      if (width === 1440 || width === 320) await page.screenshot({ path: `${directory}/${theme}-${width}-list.png`, fullPage: true, animations: "disabled" });
      await filter(page, "Needs attention");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 1440 || width === 320) await page.screenshot({ path: `${directory}/${theme}-${width}-attention.png`, fullPage: true, animations: "disabled" });
      await inspect(page);
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.scrollTo(0, 0); });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `${directory}/${theme}-${width}-detail.png`, fullPage: true, animations: "disabled" });
      await page.getByRole("button", { name: "Back to runs" }).click();
      await expect(page.getByRole("heading", { name: "Runs", exact: true })).toBeFocused();
      await noWrites(page);
    }
  }
  for (const pair of contrast) expect(pair.ratio, `${pair.theme} ${pair.foreground} on ${pair.background}`).toBeGreaterThanOrEqual(4.5);
  expect(errors).toEqual([]);
  await writeFile(`${directory}/metrics.json`, JSON.stringify({ source: "Synthetic query transport, not real accounts or execution", widths: [1440, 1024, 390, 320], contrast, pageErrors: errors }, null, 2));
});
