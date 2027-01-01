import { expect, test, type BrowserContext } from "@playwright/test";
import { docManagerPlan, inspectDocManagerPage } from "../live/docmanager-readiness-checks";

async function fixture(context: BrowserContext, html: string, status = 200) {
  const forwarded: string[] = [];
  await context.route("**/*", route => {
    forwarded.push(route.request().method());
    return route.fulfill({ status, contentType: "text/html", body: html });
  });
  return forwarded;
}

test("HTTP 200 with a client exception cannot establish rendered readiness or leak its payload", async ({ context }) => {
  await fixture(context, '<script>throw new Error("Minified React error #418; synthetic-private-payload")</script><p>Application error</p>');
  const result = await inspectDocManagerPage(context, "/", 200);
  expect(result).toMatchObject({ httpStatus: 200, rendered: false, ready: false, stage: "client rendering", pageErrors: 1, hydrationErrors: 1 });
  expect(JSON.stringify(result)).not.toContain("synthetic-private-payload");
});

test("a rendered page without a supported hook stays blocked", async ({ context }) => {
  await fixture(context, '<main><a href="/login">Sign In</a></main>');
  expect(await inspectDocManagerPage(context, "/")).toMatchObject({ rendered: true, supportedHookReady: false, ready: false });
});

test("the proposed home hook is checked without clicking or submitting", async ({ context }) => {
  const requests = await fixture(context, '<main><a data-testid="home-sign-in" href="/login">Sign In</a></main>');
  expect(await inspectDocManagerPage(context, "/")).toMatchObject({ ready: true, exactDestination: true });
  expect(requests).toEqual(["GET"]);
  expect(docManagerPlan.actions).toHaveLength(2);
});

for (const [label, html, ready] of [
  ["exact login heading without a main landmark", '<h1 data-testid="login-heading">Welcome back</h1>', true],
  ["mismatched login heading", '<main><h1 data-testid="login-heading">Wrong page</h1></main>', false],
  ["hidden login heading", '<main><h1 hidden data-testid="login-heading">Welcome back</h1></main>', false],
  ["duplicate login hooks", '<main><h1 data-testid="login-heading">Welcome back</h1><h1 data-testid="login-heading">Welcome back</h1></main>', false],
] as const) {
  test(label, async ({ context }) => {
    await fixture(context, html);
    expect(await inspectDocManagerPage(context, "/login")).toMatchObject({ supportedHookReady: ready, ready });
  });
}

test("a hook pointing to another destination cannot pass", async ({ context }) => {
  await fixture(context, '<main><a data-testid="home-sign-in" href="https://elsewhere.invalid">Sign In</a></main>');
  expect(await inspectDocManagerPage(context, "/")).toMatchObject({ ready: false, supportedHookReady: false });
});

test("readiness blocks cross-origin reads and all writes before fixture transport", async ({ context }) => {
  const requests = await fixture(context, '<script>fetch("/write", {method:"POST"}).catch(()=>{}); fetch("https://other.invalid/read").catch(()=>{});</script><main><a data-testid="home-sign-in" href="/login">Sign In</a></main>');
  const result = await inspectDocManagerPage(context, "/");
  expect(result).toMatchObject({ blockedCrossOrigin: 1, blockedNonRead: 1 });
  expect(requests).toEqual(["GET"]);
});

test("a non-200 response cannot pass even with correct markup", async ({ context }) => {
  await fixture(context, '<main><h1 data-testid="login-heading">Welcome back</h1></main>', 503);
  expect(await inspectDocManagerPage(context, "/login")).toMatchObject({ httpStatus: 503, ready: false, stage: "navigation" });
});

test("client errors remain a blocker even when the main content renders", async ({ context }) => {
  await fixture(context, '<script>throw new Error("synthetic error")</script><main><h1 data-testid="login-heading">Welcome back</h1></main>');
  expect(await inspectDocManagerPage(context, "/login")).toMatchObject({ supportedHookReady: true, pageErrors: 1, ready: false, stage: "client error" });
});

test("a redirect away from the inspected pathname cannot establish readiness", async ({ context }) => {
  await context.route("**/*", route => new URL(route.request().url()).pathname === "/"
    ? route.fulfill({ status: 302, headers: { location: "/login" } })
    : route.fulfill({ contentType: "text/html", body: '<main><a data-testid="home-sign-in" href="/login">Sign In</a></main>' }));
  expect(await inspectDocManagerPage(context, "/")).toMatchObject({ exactDestination: false, ready: false });
});

test("invalid runtime inputs are rejected before opening a page", async ({ context }) => {
  await expect(inspectDocManagerPage(context, "/docs" as "/", 20_000)).rejects.toThrow("INVALID_PREFLIGHT_BOUNDS");
  await expect(inspectDocManagerPage(context, "/", 20_001)).rejects.toThrow("INVALID_PREFLIGHT_BOUNDS");
  expect(context.pages()).toHaveLength(0);
});
