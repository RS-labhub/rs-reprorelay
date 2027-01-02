import { defineConfig } from "@playwright/test";

process.env.REPRORELAY_UI_FIXTURE_PORT ||= "3163";
export default defineConfig({
  testDir: "tests/browser", testMatch: /(?:billing|overview|settings|workspace|workspace-topbar|factory|first-visit)\.spec\.ts/,
  fullyParallel: true, workers: 2, timeout: 30000,
  use: { headless: true, channel: process.env.REPRORELAY_BROWSER_CHANNEL || "chrome" },
  webServer: [
    { command: "bun run start --port 3101", url: "http://127.0.0.1:3101/api/health", reuseExistingServer: false, env: { REPRORELAY_ENABLE_WORKER_BROKER: "false", REPRORELAY_ENABLE_ANCHOR: "false" } },
    { command: "bun tests/fixtures/workspace-server.mjs", url: `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT}/`, reuseExistingServer: false, env: { REPRORELAY_UI_FIXTURE_PORT: process.env.REPRORELAY_UI_FIXTURE_PORT } },
  ],
});
