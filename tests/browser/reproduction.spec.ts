import { test, expect } from "@playwright/test";
import { executeInContext } from "../../src/lib/factory/browser-runner";

for (const [path, expectedPass] of [["/buggy", false], ["/fixed", true]] as const) {
  test(`the same plan ${expectedPass ? "passes on the fix" : "reproduces the discount bug"}`, async ({ browser }, info) => {
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
    try {
      const result = await executeInContext(context, {
        version: 1, origin: "http://127.0.0.1:3100", path,
        actions: [
          { kind: "click", selector: '[data-testid="add-ticket"]' },
          { kind: "click", selector: '[data-testid="add-ticket"]' },
          { kind: "click", selector: '[data-testid="apply-discount"]' },
          { kind: "assert_text", selector: '[data-testid="total"]', expected: "$78" },
        ],
      }, info.outputPath("evidence"), "local-fixture");
      expect(result.assertions).toEqual([{ step: 3, passed: expectedPass }]);
    } finally { await context.close(); }
  });
}
