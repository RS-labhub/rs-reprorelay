import { expect, test } from "@playwright/test";

test("orphan cleanup remains unavailable to anonymous production HTTP clients", async ({ request }) => {
  for (const port of [3101, 3102]) {
    const base = `http://127.0.0.1:${port}`;
    const response = await request.post(`${base}/api/workspace/recovery`, { data: { teamId: "syntheticteam", runId: "syntheticrun", cleanupReviewed: true }, headers: { Origin: base }, maxRedirects: 0 });
    // AuthKit's outer proxy may deny access before the default-disabled handler is reached.
    expect([302, 303, 307, 401, 404, 503]).toContain(response.status());
    if (response.status() === 404) {
      expect(await response.json()).toEqual({ error: "DISABLED" });
      expect(response.headers()["cache-control"]).toContain("no-store");
    } else expect(await response.text()).not.toContain('"state":"closed"');
  }
});

test("production HTTP server keeps the broker disabled unless explicitly enabled", async ({ request }) => {
  const response = await request.post("http://127.0.0.1:3101/api/worker/pair", { data: {}, headers: { Authorization: `Bearer ${"t".repeat(43)}` } });
  expect(response.status()).toBe(404);
  expect(await response.json()).toEqual({ error: "DISABLED" });
});

test("execution availability is disabled by default and never reveals a scoped gate anonymously", async ({ request }) => {
  const path = "/api/workspace/execution?teamId=syntheticteam&runId=syntheticrun";
  const disabled = await request.get(`http://127.0.0.1:3101${path}`, { maxRedirects: 0 });
  expect([302, 303, 307, 401, 404, 502, 503]).toContain(disabled.status());
  if (disabled.status() === 404) expect(await disabled.json()).toEqual({ error: "DISABLED" });
  else expect(await disabled.text()).not.toContain('"gate"');
  const anonymous = await request.get(`http://127.0.0.1:3102${path}`, { maxRedirects: 0 });
  expect([302, 303, 307, 401, 502, 503]).toContain(anonymous.status());
  expect(await anonymous.text()).not.toContain('"gate"');
});

test("exact scope survives a real pending HTTP pairing without claiming or spending", async ({ request }) => {
  const base = "http://127.0.0.1:3102";
  const headers = { Authorization: `Bearer ${"s".repeat(43)}` };
  const created = await request.post(`${base}/api/worker/pair`, { data: { runId: "syntheticexactrun" }, headers });
  expect(created.status()).toBe(201);
  const pair = await created.json();
  try {
    expect(pair.runId).toBe("syntheticexactrun");
    const pending = await request.post(`${base}/api/worker/redeem`, { data: { requestId: pair.requestId }, headers });
    expect(pending.status()).toBe(202);
    expect(await pending.json()).toEqual({ status: "pending" });
    const claim = await request.post(`${base}/api/worker/claim`, { data: {}, headers });
    expect(await claim.json()).toEqual({ error: "DISABLED" });
  } finally {
    expect((await request.post(`${base}/api/worker/cancel`, { data: { requestId: pair.requestId }, headers })).status()).toBe(200);
  }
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
