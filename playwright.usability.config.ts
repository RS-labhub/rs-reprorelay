import { defineConfig } from "@playwright/test";

process.env.REPRORELAY_UI_FIXTURE_PORT ||= "3173";

export default defineConfig({
  testDir: "tests/browser",
  outputDir: "artifacts/usability-playwright",
  testMatch: /(?:approval-queue|connected-queue|reports|connected-reports|capture|connected-capture|capture-history|first-visit)\.spec\.ts/,
  fullyParallel: true,
  workers: 2,
  timeout: 30000,
  use: { headless: true, channel: process.env.REPRORELAY_BROWSER_CHANNEL || "chrome" },
  webServer: {
    command: "bun tests/fixtures/workspace-server.mjs",
    url: `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT}/`,
    reuseExistingServer: false,
    env: { REPRORELAY_UI_FIXTURE_PORT: process.env.REPRORELAY_UI_FIXTURE_PORT },
  },
});
