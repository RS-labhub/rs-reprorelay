import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import { deliverReplayVideo } from "../../src/lib/factory/video-delivery";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const clipPath = "artifacts/replay-video/synthetic/synthetic.webm";
async function fixture(page: Page, scenario = "video-review", failure = false) {
  const bytes = Uint8Array.from(await readFile(clipPath));
  await page.route("**/api/workspace/video?**", async route => {
    if (failure) return route.fulfill({ status: 403, body: "Unavailable", headers: { "Cache-Control": "no-store" } });
    const descriptor = { teamId: "syntheticVideoTeam1", videoId: "syntheticVideo1", digest: "a".repeat(64), byteLength: bytes.length, expiresAt: Date.now() + 60000 };
    const request = route.request();
    const response = await deliverReplayVideo(new Request(request.url(), { headers: request.headers() }), { open: async () => descriptor, read: async (_t, _v, _d, offset, length) => bytes.buffer.slice(offset, offset + length) });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  await page.goto(`${base}?scenario=${scenario}`);
  await expect(page.getByRole("heading", { name: "Private replay video", exact: true })).toBeVisible();
}
async function play(page: Page) {
  await page.getByRole("button", { name: "Start whole-clip review", exact: true }).click();
  const video = page.locator("video"); await expect(video).toBeVisible();
  await expect(video).toBeFocused();
  await video.evaluate(async (node: HTMLVideoElement) => { await node.play(); });
  await expect(page.getByText("The whole clip played at normal speed.", { exact: false })).toBeVisible({ timeout: 20000 });
}

test("opens no video automatically and requires actual complete playback, three attestations and final confirmation to share", async ({ page }) => {
  await fixture(page); await expect(page.locator("video")).toHaveCount(0); await expect(page.getByLabel("Video opens")).toHaveText("0");
  await play(page);
  const decision = page.getByRole("button", { name: "Review sharing decision" }); await expect(decision).toBeDisabled();
  await page.getByLabel("I watched the whole clip", { exact: false }).check();
  await page.getByLabel("I checked every part", { exact: false }).check();
  await expect(decision).toBeDisabled();
  await page.getByLabel("Share this exact clip", { exact: false }).check(); await decision.click();
  await expect(page.getByRole("dialog")).toBeVisible(); await expect(page.getByLabel("Video shares")).toHaveText("0");
  await page.getByRole("button", { name: "Confirm video sharing" }).click();
  await expect(page.getByLabel("Video shares")).toHaveText("1"); await expect(page.getByText("Shared with current team members", { exact: true })).toBeVisible(); await expect(page.locator("video")).toHaveCount(0);
});
test("seeking past unwatched frames never enables sharing", async ({ page }) => {
  await fixture(page); await page.getByRole("button", { name: "Start whole-clip review" }).click();
  const video = page.locator("video"); await video.evaluate(async (node: HTMLVideoElement) => { await new Promise<void>(resolve => node.readyState ? resolve() : node.addEventListener("loadedmetadata", () => resolve(), { once: true })); node.currentTime = node.duration - 0.1; await node.play(); });
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.ended)).toBe(true);
  await expect(page.getByLabel("I watched the whole clip", { exact: false })).toBeDisabled(); await expect(page.getByRole("button", { name: "Review sharing decision" })).toBeDisabled();
});
test("changing playback speed invalidates the whole-clip review", async ({ page }) => {
  await fixture(page); await page.getByRole("button", { name: "Start whole-clip review" }).click();
  await page.locator("video").evaluate(async (node: HTMLVideoElement) => { node.playbackRate = 4; await node.play(); });
  await expect.poll(() => page.locator("video").evaluate((node: HTMLVideoElement) => node.ended)).toBe(true);
  await expect(page.getByLabel("I watched the whole clip", { exact: false })).toBeDisabled();
});
test("handles unavailable media without leaking transport errors or retaining a shareable review", async ({ page }) => {
  await fixture(page, "video-review", true); await page.getByRole("button", { name: "Start whole-clip review" }).click();
  await expect(page.getByRole("alert")).toContainText("Playback failed"); await expect(page.locator("video")).toHaveCount(0); await expect(page.getByLabel("Video shares")).toHaveText("0");
});
for (const state of ["expired", "deleted", "empty", "ingesting", "loading", "query-error", "wrong-team"] as const) test(`hides playback and sharing for ${state} metadata`, async ({ page }) => {
  await page.goto(`${base}?scenario=video-${state}`); await expect(page.getByRole("heading", { name: "Synthetic replay video review" })).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0); await expect(page.getByRole("button", { name: /Start whole-clip review|Open private video/ })).toHaveCount(0);
});
for (const change of ["connection loss", "role loss", "expiry", "deletion"] as const) test(`disposes loaded media and review on ${change}`, async ({ page }) => {
  await fixture(page); await page.getByRole("button", { name: "Start whole-clip review" }).click(); await expect(page.locator("video")).toBeVisible();
  await page.getByRole("button", { name: `Simulate video ${change}`, exact: true }).click(); await expect(page.locator("video")).toHaveCount(0); await expect(page.getByLabel("Video shares")).toHaveText("0");
});
test("denied or mismatched opens never restore media", async ({ page }) => {
  for (const scenario of ["video-denied", "video-wrong-content"]) {
    await fixture(page, scenario); await page.getByRole("button", { name: "Start whole-clip review" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible(); await expect(page.locator("video")).toHaveCount(0); await expect(page.getByLabel("Video opens")).toHaveText("1");
  }
});
test("late opens cannot restore a review after connection loss", async ({ page }) => {
  await fixture(page, "video-open-pending"); await page.getByRole("button", { name: "Start whole-clip review" }).click();
  await expect(page.getByLabel("Video navigation locked")).toHaveText("true"); await page.getByRole("button", { name: "Simulate video connection loss" }).click(); await page.getByRole("button", { name: "Resolve pending video action" }).click();
  await expect(page.locator("video")).toHaveCount(0); await expect(page.getByLabel("Video opens")).toHaveText("1");
});
test("explicit deletion removes loaded media and an ambiguous response locks the workspace without replay", async ({ page }) => {
  await fixture(page, "video-delete-uncertain"); await page.getByRole("button", { name: "Start whole-clip review" }).click();
  await page.getByRole("button", { name: "Delete replay video" }).click(); await page.getByRole("button", { name: "Confirm video deletion" }).click();
  await expect(page.getByLabel("Video deletions")).toHaveText("1"); await expect(page.getByLabel("Video navigation locked")).toHaveText("true"); await expect(page.locator("video")).toHaveCount(0); await expect(page.getByText("Private raw payload", { exact: false })).toHaveCount(0);
});
test("request consent is initially unchecked, safe-target acknowledgment is required, and scope changes invalidate preview", async ({ page }) => {
  await page.goto(`${base}?scenario=reports`); await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  await page.getByRole("link", { name: "Reports", exact: true }).filter({ visible: true }).click(); await page.getByRole("button", { name: "Open report Synthetic discount bug" }).click();
  await page.getByRole("textbox", { name: "Relative path", exact: true }).fill("/checkout"); await page.getByRole("textbox", { name: "Test ID for action 1", exact: true }).fill("total"); await page.getByRole("textbox", { name: "Expected text for action 1", exact: true }).fill("$78");
  const consent = page.getByRole("checkbox", { name: "Record a private replay video", exact: true }); await expect(consent).not.toBeChecked();
  await consent.check(); await expect(page.getByRole("button", { name: "Validate and preview", exact: true })).toBeDisabled();
  await page.getByRole("checkbox", { name: "I am authorized to record this target", exact: false }).check(); await page.getByRole("button", { name: "Validate and preview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review this exact plan", exact: true })).toBeVisible(); await consent.uncheck();
  await expect(page.getByRole("heading", { name: "Review this exact plan", exact: true })).toHaveCount(0);
  await consent.check(); await page.getByRole("checkbox", { name: "I am authorized to record this target", exact: false }).check(); await page.getByRole("button", { name: "Validate and preview", exact: true }).click(); await page.getByRole("button", { name: "Request independent approval", exact: true }).click();
  await expect(page.getByLabel("Last synthetic plan")).toContainText('"recordVideo":true'); await expect(page.getByLabel("Last synthetic plan")).toContainText('"videoSafeTarget":true');
});
test("independent plan approval also requires explicit approval of the exact recording choice", async ({ page }) => {
  await page.goto(`${base}?scenario=queue-video`); await page.getByRole("button", { name: "Open Platform reliability workspace" }).click();
  await page.getByRole("link", { name: "Approval queue", exact: true }).filter({ visible: true }).click(); await page.getByRole("button", { name: "Review run synthetic_approval_run_1", exact: true }).click();
  await page.getByLabel("I reviewed this exact origin", { exact: false }).check(); const approve = page.getByRole("button", { name: "Approve and queue", exact: true }); await expect(approve).toBeDisabled();
  const video = page.getByLabel("I approve this recording choice", { exact: false }); await expect(video).not.toBeChecked(); await video.check(); await approve.click(); await expect(page.getByRole("dialog")).toBeVisible(); await page.getByRole("button", { name: "Confirm approval", exact: true }).click(); await expect(page.getByLabel("Queue mutation count")).toHaveText("1");
});
test("a shared clip can be played by a viewer without review or deletion controls", async ({ page }) => {
  await fixture(page, "video-viewer"); await page.getByRole("button", { name: "Open private video", exact: true }).click(); await expect(page.locator("video")).toBeVisible();
  await expect(page.getByRole("button", { name: /Review sharing decision|Delete replay video/ })).toHaveCount(0); await expect(page.getByLabel("Video reviews")).toHaveText("0");
});
for (const theme of ["light", "dark"] as const) for (const width of [1440, 1024, 390, 320]) test(`private video review layout ${theme} ${width}`, async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.name));
  await page.setViewportSize({ width, height: 900 }); await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
  await fixture(page); await page.getByRole("button", { name: "Start whole-clip review" }).focus(); await expect(page.getByRole("button", { name: "Start whole-clip review" })).toBeFocused(); await page.keyboard.press("Enter"); await expect(page.locator("video")).toBeVisible();
  await page.locator("video").evaluate(async (node: HTMLVideoElement) => { if (!node.readyState) await new Promise<void>(resolve => node.addEventListener("loadedmetadata", () => resolve(), { once: true })); await new Promise<void>(resolve => { node.addEventListener("seeked", () => resolve(), { once: true }); node.currentTime = Math.max(0, node.duration - 0.15); }); });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await mkdir("artifacts/replay-video/screenshots", { recursive: true }); await page.screenshot({ path: `artifacts/replay-video/screenshots/review-${theme}-${width}.png`, fullPage: true }); expect(errors).toEqual([]);
});
