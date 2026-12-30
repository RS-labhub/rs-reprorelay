import { expect, test } from "@playwright/test";

test("production HTTP server keeps the broker disabled unless explicitly enabled", async ({ request }) => {
  const response = await request.post("http://127.0.0.1:3101/api/worker/pair", { data: {}, headers: { Authorization: `Bearer ${"t".repeat(43)}` } });
  expect(response.status()).toBe(404);
  expect(await response.json()).toEqual({ error: "DISABLED" });
});

test("enabled loopback broker retains a bounded pending pairing across HTTP requests without auth or paid execution", async ({ request }) => {
  const base = "http://127.0.0.1:3102";
  const headers = { Authorization: `Bearer ${"t".repeat(43)}` };
  const response = await request.post(`${base}/api/worker/pair`, { data: {}, headers });
  expect(response.status()).toBe(201);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const pair = await response.json();
  expect(pair.requestId).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(Object.keys(pair).sort()).toEqual(["comparison", "expiresAt", "requestId"]);
  try {
    const pending = await request.post(`${base}/api/worker/redeem`, { data: { requestId: pair.requestId }, headers });
    expect(pending.status()).toBe(202);
    expect(await pending.json()).toEqual({ status: "pending" });
    const forged = await request.post(`${base}/api/worker/claim`, { data: {}, headers });
    expect(forged.status()).toBe(404);
    expect(await forged.json()).toEqual({ error: "DISABLED" });
    const browserAttempt = await request.post(`${base}/api/worker/redeem`, { data: { requestId: pair.requestId }, headers: { ...headers, Origin: base } });
    expect(browserAttempt.status()).toBe(403);
    const anonymous = await request.get(`${base}/api/workspace/worker/pairing?requestId=${pair.requestId}`, { maxRedirects: 0 });
    expect([302, 303, 307, 401, 503]).toContain(anonymous.status());
  } finally {
    expect((await request.post(`${base}/api/worker/cancel`, { data: { requestId: pair.requestId }, headers })).status()).toBe(200);
  }
  expect((await request.post(`${base}/api/worker/redeem`, { data: { requestId: pair.requestId }, headers })).status()).toBe(410);
});
