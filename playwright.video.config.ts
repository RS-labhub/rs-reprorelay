import { defineConfig } from "@playwright/test";

process.env.REPRORELAY_UI_FIXTURE_PORT ||= "3117";
export default defineConfig({
  testDir: "tests/browser", testMatch: /(?:replay-video|reports|approval-queue|connected-queue|runs|run-execution|evidence)\.spec\.ts/, fullyParallel: true, workers: 2, timeout: 30000,
  use: { headless: true, channel: process.env.REPRORELAY_BROWSER_CHANNEL || "chrome" },
  webServer: { command: "node tests/fixtures/workspace-server.mjs", url: `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT}/`, reuseExistingServer: false, env: { REPRORELAY_UI_FIXTURE_PORT: process.env.REPRORELAY_UI_FIXTURE_PORT } },
});
