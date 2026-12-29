import { test, expect } from "@playwright/test";

test("serves a real health endpoint and honest foundation status", async ({ request }) => {
  const root = await request.get("http://127.0.0.1:3101/");
  expect(root.status()).toBe(200);
  expect(await root.json()).toMatchObject({ product: "R's ReproRelay", phase: "foundation" });
  const health = await request.get("http://127.0.0.1:3101/api/health");
  expect(health.status()).toBe(200);
  expect(health.headers()["x-content-type-options"]).toBe("nosniff");
  expect(await health.json()).toMatchObject({ status: "ok" });
});

test("never returns workspace data to an anonymous request", async ({ request }) => {
  const response = await request.get("http://127.0.0.1:3101/api/workspace", { maxRedirects: 0 });
  // Next loads .env files itself: setup can legitimately change between runs.
  // Missing configuration must fail closed; configured auth may redirect to WorkOS.
  expect([302, 303, 307, 401, 503]).toContain(response.status());
  if (response.status() === 503) expect(await response.json()).toEqual({ error: "Authentication setup required" });
});
