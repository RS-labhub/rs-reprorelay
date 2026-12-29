import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  timeout: 30000,
  use: { headless: true, channel: process.env.REPRORELAY_BROWSER_CHANNEL === "chrome" ? "chrome" : undefined },
  webServer: [
    { command: "node scripts/fixture-server.mjs", url: "http://127.0.0.1:3100/buggy", reuseExistingServer: false },
    { command: "bun run start --port 3101", url: "http://127.0.0.1:3101/api/health", reuseExistingServer: false },
  ],
});
