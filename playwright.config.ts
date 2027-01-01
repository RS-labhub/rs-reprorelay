import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  timeout: 30000,
  use: { headless: true, channel: ["chrome", "msedge"].includes(process.env.REPRORELAY_BROWSER_CHANNEL ?? "") ? process.env.REPRORELAY_BROWSER_CHANNEL : undefined },
  webServer: [
    { command: "node scripts/fixture-server.mjs", url: "http://127.0.0.1:3100/buggy", reuseExistingServer: false },
    { command: "bun run start --port 3101", url: "http://127.0.0.1:3101/api/health", reuseExistingServer: false, env: { REPRORELAY_ENABLE_WORKER_BROKER: "false", REPRORELAY_ENABLE_ANCHOR: "false" } },
    { command: "bun run start --port 3102", url: "http://127.0.0.1:3102/api/health", reuseExistingServer: false, env: { REPRORELAY_ENABLE_WORKER_BROKER: "true", REPRORELAY_WORKER_ORIGIN: "http://127.0.0.1:3102", REPRORELAY_ENABLE_ANCHOR: "false" } },
    { command: "node tests/fixtures/workspace-server.mjs", url: `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`, reuseExistingServer: false },
  ],
});
