import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "domain", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      { test: { name: "convex", include: ["tests/convex/**/*.test.ts"], environment: "edge-runtime", server: { deps: { inline: ["convex-test"] } } } },
    ],
  },
});
