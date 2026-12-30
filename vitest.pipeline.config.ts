import { defineConfig } from "vitest/config";

// Explicit opt-in: keep the normal check suite independent of an installed browser.
export default defineConfig({
  test: {
    include: ["tests/pipeline/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 45_000,
    hookTimeout: 20_000,
  },
});
