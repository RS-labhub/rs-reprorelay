import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
async function open(page: Page, scenario = "proposals") {
  await page.goto(`${base}?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open Checkout engineering workspace", exact: true }).click();
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Navigation", exact: true }).click();
  await page.getByRole("link", { name: "Runs", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Inspect run synthetic_mismatch", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Patch proposals", exact: true })).toBeVisible();
}
async function inspect(page: Page, id = "synthetic_pending_proposal") {
  await page.getByRole("button", { name: `Inspect proposal ${id}`, exact: true }).click();
  if (await page.getByRole("heading", { name: "Review stored proposal", exact: true }).count()) await expect(page.getByRole("heading", { name: "Review stored proposal", exact: true })).toBeFocused();
}
async function attest(page: Page) { await page.getByRole("checkbox", { name: /I reviewed this exact diff/ }).check(); }
async function confirm(page: Page, decision = "acceptance") { await page.getByRole("button", { name: `Confirm proposal ${decision}`, exact: true }).click(); }
async function noWrites(page: Page) {
  await expect(page.getByLabel("Proposal decisions", { exact: true })).toHaveText("0");
  await expect(page.getByLabel("Forbidden proposal operations", { exact: true })).toHaveText("0");
}

test("completed-run proposals show honest bounded metadata without creating, applying or executing", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await open(page);
  await expect(page.getByRole("list", { name: "Run patch proposals" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.locator(".proposal-section")).toContainText("Accepted does not mean applied, merged, deployed or verified");
  await expect(page.locator(".proposal-section")).toContainText("bounded window, not a total count");
  await expect(page.getByRole("button", { name: /Create proposal|Generate proposal|Apply patch|Apply proposal|Merge proposal|Deploy|Claim run|Start browser|Verify fix/ })).toHaveCount(0);
  await noWrites(page);
  expect(external).toEqual([]);
});

test("review displays full supplied revision, literal diff and exact recorded assertions before explicit acceptance", async ({ page }) => {
  await open(page); await inspect(page);
  await expect(page.locator(".proposal-context")).toContainText("a".repeat(40));
  await expect(page.locator(".proposal-context")).toContainText("repository unverified");
  await expect(page.locator(".proposal-context")).toContainText("Participant 1");
  await expect(page.locator(".proposal-context")).toContainText("Not recorded");
  await expect(page.locator(".proposal-context")).not.toContainText(/user_/);
  const diff = page.getByRole("region", { name: "Stored proposal diff", exact: true });
  await expect(diff).toContainText("+const discount = 20;");
  await expect(diff).toContainText("<b>literal markup</b>");
  await expect(diff.locator("b,img,a,script")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Proposal evidence actions" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("list", { name: "Proposal evidence actions" })).toContainText("Mismatch");
  await expect(page.getByRole("list", { name: "Proposal evidence actions" }).locator("pre").first()).toHaveText("$78");
  const accept = page.getByRole("button", { name: "Accept proposal", exact: true });
  await expect(accept).toBeDisabled();
  await attest(page); await accept.click();
  await expect(page.getByRole("dialog")).toContainText("does not write files, run commands, create a commit");
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await noWrites(page);
  await confirm(page);
  await expect(page.getByLabel("Proposal decisions", { exact: true })).toHaveText("1");
  await expect(page.locator(".proposal-review")).toContainText("Accepted, not applied");
  await expect(page.getByRole("status").filter({ hasText: "No files were applied" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept proposal", exact: true })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Run plan observations" })).toContainText("Mismatch");
  await expect(page.getByLabel("Forbidden proposal operations", { exact: true })).toHaveText("0");
});

test("rejection requires its own reviewed confirmation and records no application or verification", async ({ page }) => {
  await open(page); await inspect(page);
  await expect(page.getByRole("button", { name: "Reject proposal", exact: true })).toBeDisabled();
  await attest(page); await page.getByRole("button", { name: "Reject proposal", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("stored decision cannot be changed");
  await confirm(page, "rejection");
  await expect(page.getByLabel("Last proposal decision", { exact: true })).toHaveText("rejected");
  await expect(page.locator(".proposal-review")).toContainText("Rejected, not applied");
  await expect(page.getByRole("status").filter({ hasText: "Proposal rejected as an inert review decision" })).toBeVisible();
});

test("viewers/developers read inert suggestions without decisions and owners cannot review their own", async ({ page }) => {
  for (const scenario of ["proposals-viewer", "proposals-developer"]) {
    await open(page, scenario); await inspect(page);
    await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toBeVisible();
    await expect(page.locator(".proposal-review")).toContainText("current access is read-only");
    await expect(page.getByRole("button", { name: /Accept proposal|Reject proposal/ })).toHaveCount(0);
    await noWrites(page);
  }
  await open(page); await inspect(page, "synthetic_own_proposal");
  await expect(page.locator(".proposal-review")).toContainText("owners have no self-review shortcut");
  await expect(page.getByRole("checkbox", { name: /I reviewed this exact diff/ })).toHaveCount(0);
  await noWrites(page);
});

test("accepted/rejected records retain historical attribution without offering another decision", async ({ page }) => {
  for (const [id, label] of [["synthetic_accepted_proposal", "Accepted, not applied"], ["synthetic_rejected_proposal", "Rejected, not applied"]]) {
    await open(page); await inspect(page, id);
    await expect(page.locator(".proposal-review")).toContainText(label);
    await expect(page.locator(".proposal-context")).toContainText("Participant 1");
    await expect(page.locator(".proposal-context")).toContainText("Participant 2");
    await expect(page.locator(".proposal-context")).not.toContainText(/user_/);
    await expect(page.getByRole("button", { name: /Accept proposal|Reject proposal/ })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toBeVisible();
    await noWrites(page);
  }
});

test("invalid stored records withhold content and Unicode controls are visible rather than executed", async ({ page }) => {
  await open(page); await inspect(page, "synthetic_invalid_proposal");
  await expect(page.locator(".proposal-review")).toContainText("content has not been reconstructed");
  await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Accept proposal|Reject proposal/ })).toHaveCount(0);
  await open(page, "proposals-controls"); await inspect(page);
  await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toContainText("x\\u202ey\\u0000");
  await noWrites(page);
});

test("changed proposal/evidence snapshots and another review discard attestations and obsolete dialogs", async ({ page }) => {
  for (const control of ["Change stored proposal", "Change proposal evidence", "Decide proposal elsewhere"]) {
    await open(page); await inspect(page); await attest(page);
    await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
    await page.getByRole("button", { name: control, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const checkbox = page.getByRole("checkbox", { name: /I reviewed this exact diff/ });
    if (control === "Decide proposal elsewhere") await expect(checkbox).toHaveCount(0);
    else await expect(checkbox).not.toBeChecked();
    await noWrites(page);
  }
});

test("missing, loading, foreign and empty proposal list states fail closed without fake content", async ({ page }) => {
  for (const scenario of ["proposals-list-missing", "proposals-foreign-list"]) {
    await open(page, scenario);
    await expect(page.getByRole("alert")).toContainText("Proposal review unavailable");
    await expect(page.getByRole("list", { name: "Run patch proposals" })).toHaveCount(0);
    await expect(page.getByText("Synthetic raw provider payload", { exact: false })).toHaveCount(0);
  }
  await open(page, "proposals-list-loading");
  await expect(page.getByRole("status").filter({ hasText: "metadata, not applying files" })).toBeVisible();
  await open(page, "proposals-empty");
  await expect(page.getByRole("heading", { name: "No stored proposals for this run", exact: true })).toBeVisible();
  await expect(page.locator(".proposal-section")).toContainText("Only saved suggestions appear here");
  await expect(page.locator(".proposal-section")).not.toContainText("this slice");
  await noWrites(page);
});

test("selected detail has independent authorization/loading and query loss removes old diffs and review", async ({ page }) => {
  for (const scenario of ["proposals-detail-missing", "proposals-foreign-detail"]) {
    await open(page, scenario); await inspect(page);
    await expect(page.getByRole("alert")).toContainText("Proposal review unavailable");
    await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
  }
  await open(page, "proposals-detail-loading"); await inspect(page);
  await expect(page.getByRole("status").filter({ hasText: "Loading this proposal and its evidence snapshot" })).toBeVisible();
  await open(page); await inspect(page); await attest(page);
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
  await page.getByRole("button", { name: "Fail proposal detail", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore proposal subscriptions", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /I reviewed this exact diff/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Load proposal detail", exact: true }).click();
  await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
  await noWrites(page);
});

test("pending decisions share evidence/run/workspace locks, prevent duplicate submit and block dialog dismissal", async ({ page }) => {
  for (const choice of ["Accept proposal", "Reject proposal"]) {
    await open(page, "proposals-decision-pending"); await inspect(page); await attest(page);
    await page.getByRole("button", { name: choice, exact: true }).click();
    await confirm(page, choice === "Accept proposal" ? "acceptance" : "rejection");
    await expect(page.getByRole("button", { name: "Recording proposal decision…", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Back to proposals", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add evidence", exact: true })).toBeDisabled();
    await expect(page.getByRole("combobox", { name: "Current team", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Resolve proposal decision", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeEnabled();
    await expect(page.getByLabel("Proposal decisions", { exact: true })).toHaveText("1");
  }
});

test("uncertain and stale decisions hide obsolete content and stay locked without replay", async ({ page }) => {
  for (const scenario of ["proposals-decision-uncertain", "proposals-decision-stale"]) {
    await open(page, scenario); await inspect(page); await attest(page);
    await page.getByRole("button", { name: "Accept proposal", exact: true }).click(); await confirm(page);
    await expect(page.getByRole("alert")).toContainText(scenario.endsWith("stale") ? "changed after review" : "not confirmed");
    await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Back to runs", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add evidence", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Proposal decisions", { exact: true })).toHaveText("1");
    await expect(page.getByText("Synthetic raw provider payload", { exact: false })).toHaveCount(0);
  }
});

test("denied decisions hide the whole obsolete run and evidence surface", async ({ page }) => {
  await open(page, "proposals-decision-denied"); await inspect(page); await attest(page);
  await page.getByRole("button", { name: "Reject proposal", exact: true }).click(); await confirm(page, "rejection");
  await expect(page.getByRole("alert").filter({ hasText: "Your access could not be confirmed" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Run plan observations" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Private evidence", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
});

test("confirmed decisions cannot repeat while subscription metadata is still pending", async ({ page }) => {
  await open(page, "proposals-confirmed-no-update"); await inspect(page); await attest(page);
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click(); await confirm(page);
  await expect(page.getByRole("status").filter({ hasText: "Waiting for current stored review metadata" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept proposal", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Reject proposal", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Proposal decisions", { exact: true })).toHaveText("1");
});

test("late decisions after role/session loss cannot restore old dialogs, records or locks", async ({ page }) => {
  for (const control of ["Demote proposal role", "Lose proposal session"]) {
    await open(page, "proposals-decision-pending"); await inspect(page); await attest(page);
    await page.getByRole("button", { name: "Accept proposal", exact: true }).click(); await confirm(page);
    await page.getByRole("button", { name: control, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await page.getByRole("button", { name: "Resolve proposal decision", exact: true }).click();
    await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Proposal decisions", { exact: true })).toHaveText("1");
    if (control === "Demote proposal role") await expect(page.getByRole("combobox", { name: "Current team", exact: true })).toBeEnabled();
  }
});

test("team, role, membership, run query and connection changes discard review state without decisions", async ({ page }) => {
  for (const control of ["Demote proposal role", "Remove proposal memberships", "Fail proposal run", "Lose proposal session", "Lose proposal connection"]) {
    await open(page); await inspect(page); await attest(page);
    await page.getByRole("button", { name: control, exact: true }).click();
    await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /I reviewed this exact diff/ })).toHaveCount(0);
    await noWrites(page);
  }
  await open(page); await inspect(page);
  await page.getByRole("combobox", { name: "Current team", exact: true }).click();
  await page.getByRole("option", { name: "Platform reliability", exact: true }).click();
  await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toHaveCount(0);
});

test("bounded list changes do not drop an independently selected proposal", async ({ page }) => {
  await open(page, "proposals-truncated");
  await expect(page.getByRole("status").filter({ hasText: "Only the newest 50" })).toBeVisible();
  await inspect(page);
  await page.getByRole("button", { name: "Remove proposal from list window", exact: true }).click();
  await expect(page.getByRole("region", { name: "Stored proposal diff", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to proposals", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Patch proposals", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Inspect proposal synthetic_pending_proposal", exact: true })).toHaveCount(0);
  await noWrites(page);
});

test("review confirmation has safe initial focus, keyboard wrapping and cancellation with no side effects", async ({ page }) => {
  await open(page); await inspect(page); await attest(page);
  const accept = page.getByRole("button", { name: "Accept proposal", exact: true });
  await accept.click();
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "Confirm proposal acceptance", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(accept).toBeFocused();
  await noWrites(page);
});

test("both-theme proposal review preserves contained diff scrolling, readable contrast and mobile controls", async ({ page }) => {
  test.setTimeout(90_000);
  const directory = ".impeccable/review/proposals";
  await mkdir(directory, { recursive: true });
  const errors: string[] = [], external: string[] = [];
  const contrast: { theme: string; foreground: string; background: string; ratio: number }[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript((value) => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await open(page, "proposals-long"); await inspect(page);
      const diff = page.getByRole("region", { name: "Stored proposal diff", exact: true });
      await diff.focus(); await expect(diff).toBeFocused();
      expect(await diff.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 1440) {
        const pairs = await page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          const luminance = (token: string) => {
            const value = style.getPropertyValue(`--${token}`).trim().replace("#", "");
            const rgb = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255).map((number) => number <= .04045 ? number / 12.92 : ((number + .055) / 1.055) ** 2.4);
            return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
          };
          return [["ink", "surface"], ["ink-secondary", "surface"], ["action-ink", "action"], ["success", "surface-subtle"], ["danger", "surface-subtle"], ["information", "surface-subtle"]].map(([foreground, background]) => ({ foreground, background, ratio: (Math.max(luminance(foreground), luminance(background)) + .05) / (Math.min(luminance(foreground), luminance(background)) + .05) }));
        });
        contrast.push(...pairs.map((pair) => ({ theme, ...pair })));
      }
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
      const height = await page.locator(".proposal-section").evaluate((element) => Math.ceil(element.getBoundingClientRect().height));
      await page.setViewportSize({ width, height: Math.max(1000, height + 96) });
      await page.locator(".proposal-section").screenshot({ path: `${directory}/${theme}-${width}-review.png`, animations: "disabled" });
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${directory}/${theme}-${width}-page.png`, fullPage: true, animations: "disabled" });
      await attest(page); await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 1440 || width === 320) await page.screenshot({ path: `${directory}/${theme}-${width}-confirmation.png`, fullPage: true, animations: "disabled" });
      await page.keyboard.press("Escape");
      await noWrites(page);
    }
  }
  expect(errors).toEqual([]); expect(external).toEqual([]);
  for (const pair of contrast) expect(pair.ratio, `${pair.theme} ${pair.foreground} on ${pair.background}`).toBeGreaterThanOrEqual(4.5);
  await writeFile(`${directory}/metrics.json`, JSON.stringify({ source: "Synthetic proposal/run transport, no live accounts, repository or model calls", widths: [1440, 1024, 390, 320], contrast, errors, external }, null, 2));
});
