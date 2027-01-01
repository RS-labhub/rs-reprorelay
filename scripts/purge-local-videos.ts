import { purgeLocalReplayVideos } from "../src/lib/factory/worker-video";

if (process.argv.length !== 2) throw new Error("This command accepts no paths or options.");
try {
  const { removed, skipped } = await purgeLocalReplayVideos();
  console.log(`Private replay scratch cleanup: ${removed} expired directories removed, ${skipped} skipped for manual inspection.`);
} catch {
  console.error("Private replay scratch cleanup could not be confirmed. Inspect local worker storage before enabling recording.");
  process.exitCode = 1;
}
