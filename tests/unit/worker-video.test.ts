import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { BrowserContext, Page, Video } from "playwright";
import { assertReplayRecorderAvailable, PrivateReplayVideo, purgeLocalReplayVideos } from "../../src/lib/factory/worker-video";
import { syntheticWebm } from "../fixtures/synthetic-webm";

const temporary = vi.hoisted(() => ({ root: "" }));
const registry = vi.hoisted(() => ({ available: true }));
vi.mock("node:os", () => ({ tmpdir: () => temporary.root }));
vi.mock("node:module", () => ({ createRequire: () => () => ({ registry: { registry: { findExecutable: (name: string) => name === "ffmpeg" ? { executablePathOrDie: () => { if (!registry.available) throw new Error("Raw executable path"); return "synthetic-ffmpeg"; } } : undefined } } }) }));
const root = resolve("artifacts/replay-video");
const exists = (path: string) => access(path).then(() => true, () => false);
beforeEach(async () => { await mkdir(root, { recursive: true }); temporary.root = await mkdtemp(join(root, "cleanup-")); });
afterEach(async () => { const path = resolve(temporary.root); if (dirname(path) !== root || !/^cleanup-[A-Za-z0-9]{6}$/.test(basename(path))) throw new Error("Invalid test cleanup root"); await rm(path, { recursive: true, force: true }); });
async function recorder(fail = false) {
  const capture = await PrivateReplayVideo.create();
  let pageListener!: (page: Page) => void;
  capture.observe({ on: (_event: string, listener: (page: Page) => void) => { pageListener = listener; } } as unknown as BrowserContext);
  const video = { saveAs: async (path: string) => { await writeFile(path, new Uint8Array(syntheticWebm())); }, delete: async () => { if (fail) throw new Error("Synthetic cleanup failure"); } } as unknown as Video;
  pageListener({ video: () => video } as unknown as Page);
  return capture;
}
describe("private replay scratch lifecycle", () => {
  it("preflights the installed recorder before paid work and sanitizes missing binary errors", () => {
    expect(() => assertReplayRecorderAvailable()).not.toThrow(); registry.available = false;
    try { expect(() => assertReplayRecorderAvailable()).toThrow("DISABLED"); } finally { registry.available = true; }
  });
  it("creates a fresh bounded recorder, reads only its own file and deletes the copy and marker", async () => {
    const capture = await recorder(); expect(capture.options().recordVideo.size).toEqual({ width: 1280, height: 720 });
    expect(await capture.bytes()).toEqual(syntheticWebm()); expect(JSON.stringify(capture)).toBe("{}");
    await capture.dispose(); expect(await exists(capture.dir)).toBe(false);
  });
  it("retains recovery metadata if normal cleanup fails", async () => {
    const capture = await recorder(true); await capture.bytes(); await expect(capture.dispose()).rejects.toThrow("VIDEO_CLEANUP_FAILED");
    expect(await exists(join(capture.dir, "reprorelay-video.json"))).toBe(true);
  });
  it("cleans marked scratch older than a day and preserves current captures", async () => {
    const stale = await recorder(); await stale.bytes();
    await writeFile(join(stale.dir, "reprorelay-video.json"), JSON.stringify({ format: "reprorelay-private-video-v1", createdAt: Date.now() - 86_400_001 }));
    const current = await recorder(); // Creation runs the same bounded recovery before allocating a new directory.
    expect(await exists(stale.dir)).toBe(false); expect(await exists(current.dir)).toBe(true); await current.dispose();
  });
  it("never deletes unmarked or unfamiliar files or adopts invalid recovery metadata", async () => {
    const unmarked = await mkdtemp(join(temporary.root, "reprorelay-video-")); await writeFile(join(unmarked, "clip.webm"), "Synthetic unrelated data");
    const stale = await recorder(); await stale.bytes();
    await writeFile(join(stale.dir, "reprorelay-video.json"), JSON.stringify({ format: "reprorelay-private-video-v1", createdAt: Date.now() - 86_400_001 }));
    await writeFile(join(stale.dir, "unfamiliar.txt"), "Preserve this file");
    const result = await purgeLocalReplayVideos(); expect(result.removed).toBe(0); expect(result.skipped).toBeGreaterThan(0);
    expect(await exists(join(unmarked, "clip.webm"))).toBe(true); expect(await exists(join(stale.dir, "clip.webm"))).toBe(true);
  });
});
