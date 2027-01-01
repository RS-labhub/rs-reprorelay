import { lstat, mkdtemp, open, readdir, readFile, realpath, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import type { BrowserContext, Video } from "playwright";
import { createRequire } from "node:module";
import { MAX_VIDEO_BYTES, validateReplayWebm } from "../domain/replay-video";
import { bounded, WorkerError } from "../domain/worker";

export interface ReplayVideoSink { save(bytes: ArrayBuffer): Promise<void> }
const markerName = "reprorelay-video.json";
const markerFormat = "reprorelay-private-video-v1";
const LOCAL_VIDEO_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Use the installed Playwright registry's exact binary selection, before pairing or allocating a paid session. */
export function assertReplayRecorderAvailable(): void {
  try {
    const core = createRequire(import.meta.url)("playwright-core/lib/coreBundle") as { registry: { registry: { findExecutable(name: string): { executablePathOrDie(language: string): string } | undefined } } };
    if (!core.registry.registry.findExecutable("ffmpeg")?.executablePathOrDie("javascript")) throw new Error();
  } catch { throw new WorkerError("DISABLED"); }
}

/** Crash recovery only for our marked, day-old directories. No recursive removal or unrelated-file adoption. */
export async function purgeLocalReplayVideos(): Promise<{ removed: number; skipped: number }> {
  const root = await realpath(tmpdir()); let removed = 0; let skipped = 0;
  const names = (await readdir(root)).filter(name => /^reprorelay-video-[A-Za-z0-9]{6}$/.test(name)).sort().slice(0, 50);
  for (const name of names) {
    try {
      const dir = resolve(root, name); const stat = await lstat(dir);
      if (dirname(dir) !== root || !stat.isDirectory() || stat.isSymbolicLink() || relative(dir, await realpath(dir)) !== "") continue;
      if (typeof process.getuid === "function" && (stat.uid !== process.getuid() || stat.mode & 0o077)) continue;
      const markerPath = join(dir, markerName); const markerStat = await lstat(markerPath);
      if (!markerStat.isFile() || markerStat.isSymbolicLink() || markerStat.nlink !== 1 || markerStat.size > 256) continue;
      const marker: unknown = JSON.parse(await readFile(markerPath, "utf8"));
      if (!marker || typeof marker !== "object" || Object.keys(marker).sort().join(",") !== "createdAt,format" || !("format" in marker) || marker.format !== markerFormat || !("createdAt" in marker) || typeof marker.createdAt !== "number" || !Number.isSafeInteger(marker.createdAt) || marker.createdAt < 0 || Date.now() - marker.createdAt < LOCAL_VIDEO_RETENTION_MS) continue;
      const files = await readdir(dir);
      if (files.length > 52 || files.some(file => file !== markerName && !/^(?:[a-f0-9]{32}|clip)\.webm$/.test(file))) { skipped++; continue; }
      let valid = true;
      for (const file of files) { const s = await lstat(join(dir, file)); if (!s.isFile() || s.isSymbolicLink() || s.nlink !== 1) valid = false; }
      if (!valid) { skipped++; continue; }
      for (const file of files.filter(file => file !== markerName)) await unlink(join(dir, file));
      await unlink(markerPath);
      await rmdir(dir); removed++;
    } catch { skipped++; }
  }
  return { removed, skipped };
}

/** A fresh private temporary directory per opted-in replay, with no arbitrary-file input. */
export class PrivateReplayVideo {
  private videos: Video[] = [];
  private constructor(readonly dir: string) {}
  static async create(): Promise<PrivateReplayVideo> {
    await purgeLocalReplayVideos();
    const dir = await mkdtemp(join(tmpdir(), "reprorelay-video-"));
    try { await writeFile(join(dir, markerName), JSON.stringify({ format: markerFormat, createdAt: Date.now() }), { flag: "wx", mode: 0o600 }); }
    catch (error) { await rmdir(dir); throw error; }
    return new PrivateReplayVideo(dir);
  }
  toJSON(): Record<string, never> { return {}; }
  observe(context: BrowserContext): void {
    context.on("page", page => { const video = page.video(); if (video) this.videos.push(video); });
  }
  options(): { recordVideo: { dir: string; size: { width: number; height: number } }; viewport: { width: number; height: number } } {
    return { recordVideo: { dir: this.dir, size: { width: 1280, height: 720 } }, viewport: { width: 1280, height: 720 } };
  }
  async bytes(): Promise<ArrayBuffer> {
    const video = this.videos[0]; if (!video) throw new Error("VIDEO_UNAVAILABLE");
    const path = join(this.dir, "clip.webm");
    await bounded(video.saveAs(path), 10_000, "RECONCILE_REQUIRED");
    const file = await open(path, "r");
    try {
      const stat = await file.stat();
      if (!stat.isFile() || !stat.size || stat.size > MAX_VIDEO_BYTES) throw new Error("INVALID_REPLAY_VIDEO");
      const buffer = Buffer.alloc(stat.size + 1); let length = 0;
      while (length < buffer.length) { const part = await file.read(buffer, length, buffer.length - length, length); if (!part.bytesRead) break; length += part.bytesRead; }
      if (length !== stat.size || (await file.stat()).size !== stat.size) throw new Error("INVALID_REPLAY_VIDEO");
      const bytes = Uint8Array.from(buffer.subarray(0, length)).buffer;
      validateReplayWebm(bytes); return bytes;
    } finally { await file.close(); }
  }
  async dispose(): Promise<void> {
    // Delete only our known copy and Playwright's own artifacts. Never recursively delete a computed path.
    const results = await Promise.allSettled(this.videos.map(v => bounded(v.delete(), 5000, "RECONCILE_REQUIRED")));
    try { await unlink(join(this.dir, "clip.webm")); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    if (results.some(r => r.status === "rejected") || (await readdir(this.dir)).some(file => file !== markerName)) throw new Error("VIDEO_CLEANUP_FAILED");
    await unlink(join(this.dir, markerName));
    await rmdir(this.dir);
  }
}
