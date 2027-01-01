// Explicit local-only clip generation. No external navigation, credentials, provider or application writes.
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { validateReplayWebm } from "../../src/lib/domain/replay-video";

const dir = resolve("artifacts/replay-video/synthetic");
await mkdir(dir, { recursive: true });
if (!process.argv.includes("--validate-existing")) {
const browser = await chromium.launch({ channel: process.env.REPRORELAY_BROWSER_CHANNEL || "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 320, height: 180 }, recordVideo: { dir, size: { width: 320, height: 180 } } });
  await context.route("**/*", route => route.abort());
  const page = await context.newPage(); const video = page.video()!;
  await page.setContent('<html><body style="background:#fafafa;color:#27272a;font:18px sans-serif"><h1>SYNTHETIC REPLAY</h1><p>Local test material only</p></body></html>');
  await page.waitForTimeout(1200);
  await context.close(); await video.saveAs(resolve(dir, "synthetic.webm")); await video.delete();
} finally { await browser.close(); }
}
const bytes = Uint8Array.from(await readFile(resolve(dir, "synthetic.webm"))).buffer;
const info = validateReplayWebm(bytes);
await writeFile(resolve(dir, "metadata.json"), JSON.stringify(info));
console.log(JSON.stringify({ synthetic: true, ...info }));
