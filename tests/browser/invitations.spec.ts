import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const base = `http://127.0.0.1:${process.env.REPRORELAY_UI_FIXTURE_PORT || 3103}/`;
const syntheticToken = "a".repeat(64);
async function open(page: Page, scenario = "invitation-join") { const url = `${base}?scenario=${scenario}#${syntheticToken}`; if (page.url() === url) await page.goto(base); await page.goto(url); }
async function review(page: Page) { await page.getByRole("button", { name: "Review invitation", exact: true }).click(); await expect(page.getByRole("heading", { name: "Invitation engineering", exact: true })).toBeFocused(); }
async function confirmJoin(page: Page) { await page.getByRole("checkbox", { name: "I reviewed this exact team and role and want this account to join.", exact: true }).check(); await page.getByRole("button", { name: "Join this team", exact: true }).click(); }

test("development effect replay preserves a private invitation link until explicit review", async ({ page }) => {
  await page.goto(`${base}?scenario=invitation-strict#${syntheticToken}`);
  const field = page.getByLabel("Private invitation link or code", { exact: true });
  await expect(field).toHaveValue(syntheticToken);
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
  expect(await page.evaluate(token => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }).includes(token), syntheticToken)).toBe(false);
  await page.evaluate(() => { window.location.hash = "b".repeat(64); });
  await expect(field).toHaveValue("b".repeat(64));
  await page.evaluate(() => { window.location.hash = "not-a-valid-code"; });
  await expect(field).toHaveValue("");
  await page.evaluate(token => { window.location.hash = token; }, syntheticToken);
  await expect(field).toHaveValue(syntheticToken);
  await review(page);
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("1");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
});

test("opening an invitation keeps explicit acceptance and sends existing members to their workspace without another join", async ({ page }) => {
  // The synthetic server has no favicon; satisfy that browser request without masking application errors.
  await page.route(`${base}favicon.ico`, route => route.fulfill({ status: 204 }));
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("request", request => requests.push(request.url()));
  await open(page);
  await expect(page.getByLabel("Private invitation link or code", { exact: true })).toHaveValue(syntheticToken);
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await review(page);
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toBeDisabled();
  await confirmJoin(page);
  await expect(page.getByRole("button", { name: "Keep unchanged", exact: true })).toBeFocused();
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You joined the team", exact: true })).toBeVisible();
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
  expect(requests.every(url => !url.includes(syntheticToken))).toBe(true);
  expect(await page.evaluate(token => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }).includes(token), syntheticToken)).toBe(false);
  await open(page, "invitation-already-member");
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
  await page.getByRole("button", { name: "Review invitation", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You’re already on the team", exact: true })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "already belongs to" })).toContainText("Invitation engineering");
  await expect(page.getByRole("status").filter({ hasText: "already belongs to" })).toContainText("Your role stays the same");
  await expect(page.getByRole("link", { name: "Open workspace", exact: true })).toHaveAttribute("href", "/app");
  await expect(page.getByRole("link", { name: "Back to home", exact: true })).toHaveAttribute("href", "/");
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("1");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Private invitation link or code", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Lose invitation session", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You’re already on the team", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("signed-out handoff does not redirect a secret to sign-in or fetch invitation details", async ({ page }) => {
  await open(page, "invitation-signed-out");
  await expect(page.getByRole("heading", { name: "Sign in before joining", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/sign-in?from=join");
  await expect(page.getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/sign-up?from=join");
  await expect(page.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("link", { name: "R's ReproRelay, home", exact: true })).toHaveAttribute("href", "/");
  await expect(page.getByRole("link", { name: "Open workspace" })).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByText("After signing in, reopen your invitation or paste its code.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
});
test("invalid, cross-origin and query-string links are rejected locally without inspecting", async ({ page }) => {
  await open(page); const field = page.getByLabel("Private invitation link or code", { exact: true });
  for (const value of ["bad", `https://other.invalid/join#${syntheticToken}`, `${base}join?token=${syntheticToken}`]) {
    await field.fill(value); await page.getByRole("button", { name: "Review invitation", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("valid invitation code");
  }
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
});
test("revoked and unavailable invitations hide old review and never grant access", async ({ page }) => {
  await page.route(`${base}favicon.ico`, route => route.fulfill({ status: 204 }));
  const errors: string[] = [];
  const notices: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
    if (message.type() === "log") notices.push(message.text());
  });
  await open(page, "invitation-invalid"); await page.getByRole("button", { name: "Review invitation", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable, expired, revoked or already used");
  expect(notices).toContain("[CONVEX] Invitation unavailable. Ask a current owner for a new link.");
  expect(errors).toEqual([]);
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toHaveCount(0);
  await open(page); await review(page); await confirmJoin(page);
  await page.getByRole("button", { name: "Revoke fixture invitation", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("unavailable, expired, revoked or already used");
  await expect(page.getByRole("heading", { name: "Invitation engineering", exact: true })).toHaveCount(0);
});
test("pending and uncertain acceptance prevent duplicates or automatic replay", async ({ page }) => {
  await open(page, "invitation-pending"); await review(page); await confirmJoin(page);
  await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("button", { name: "Joining team…", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("a").filter({ hasText: /^Continue to workspace$/ })).not.toHaveAttribute("href");
  await expect(page.getByRole("link", { name: "Back to home", exact: true })).not.toHaveAttribute("href");
  await expect(page.getByRole("link", { name: "R's ReproRelay, home", exact: true })).not.toHaveAttribute("href");
  await page.getByRole("button", { name: "Resolve invitation request", exact: true }).evaluate((element: HTMLButtonElement) => element.click());
  await expect(page.getByRole("heading", { name: "You joined the team", exact: true })).toBeVisible();
  await open(page, "invitation-uncertain"); await review(page); await confirmJoin(page); await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("change was not confirmed");
  await expect(page.getByText("Synthetic raw provider detail", { exact: false })).toHaveCount(0);
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
  await expect(page.getByRole("button", { name: "Join this team", exact: true })).toHaveCount(0);
});
test("connection/session loss clears review, secrets and late pending results", async ({ page }) => {
  for (const label of ["Lose invitation session", "Lose invitation connection"]) {
    await open(page, "invitation-pending"); await review(page); await confirmJoin(page); await page.getByRole("button", { name: "Confirm joining team", exact: true }).click();
    await page.getByRole("button", { name: label, exact: true }).evaluate((element: HTMLButtonElement) => element.click());
    await page.getByRole("button", { name: "Resolve invitation request", exact: true }).click();
    await expect(page.getByRole("heading", { name: "You joined the team", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Restore invitation connection", exact: true }).click();
    await expect(page.getByLabel("Private invitation link or code", { exact: true })).toHaveValue("");
  }
});
test("owner creation defaults to viewer, requires role attestation, supports private copy fallback and deliberate revocation", async ({ page }) => {
  await open(page, "invitation-owner");
  await expect(page.getByRole("combobox", { name: "Invited role", exact: true })).toHaveText("Viewer");
  await expect(page.getByRole("button", { name: "Create join code", exact: true })).toBeDisabled();
  await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check();
  await page.getByRole("button", { name: "Create join code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toBeVisible();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } }));
  await page.getByRole("button", { name: "Copy invitation link", exact: true }).click();
  await expect(page.getByLabel("Invitation link for manual copy", { exact: true })).toHaveValue(/\/join#[a-f0-9]{64}$/);
  await page.getByRole("button", { name: "Revoke invitation synthetic_invitation_1", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Existing members keep their access");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("1");
  await page.getByRole("button", { name: "Revoke invitation synthetic_invitation_1", exact: true }).click();
  await page.getByRole("button", { name: "Revoke invitation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Team invitations", exact: true })).toContainText("revoked");
  await expect(page.getByLabel("Membership control writes", { exact: true })).toHaveText("0");
});
test("invitation writes share access-settings locks and obsolete owner/query contexts discard links", async ({ page }) => {
  await open(page, "invitation-owner-pending"); await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check(); await page.getByRole("button", { name: "Create join code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Members", exact: true })).toBeDisabled();
  await expect(page.getByLabel("Invitation navigation locked", { exact: true })).toHaveText("true");
  await page.getByRole("button", { name: "Demote invitation owner", exact: true }).click();
  await page.getByRole("button", { name: "Resolve invitation request", exact: true }).click();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
  for (const label of ["Fail invitation query", "Load invitation query"]) {
    await open(page, "invitation-owner"); await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check(); await page.getByRole("button", { name: "Create join code", exact: true }).click();
    await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toBeVisible();
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
  }
});

test("role edits reset owner review, expired previews clear the secret and uncertain creation hides old link material", async ({ page }) => {
  await open(page, "invitation-owner");
  await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check();
  await page.getByRole("combobox", { name: "Invited role", exact: true }).click();
  await page.getByRole("option", { name: "Admin", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /I authorize one recipient/ })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Create join code", exact: true })).toBeDisabled();
  await open(page, "invitation-expiring"); await review(page);
  await expect(page.getByRole("alert").filter({ hasText: "displayed invitation has expired" })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("heading", { name: "Invitation engineering", exact: true })).toHaveCount(0);
  await open(page, "invitation-owner-uncertain");
  await page.getByRole("checkbox", { name: /I authorize one recipient/ }).check();
  await page.getByRole("button", { name: "Create join code", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("change was not confirmed");
  await expect(page.getByRole("button", { name: "Create join code", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copy invitation link", exact: true })).toHaveCount(0);
});
test("both-theme invitation forms preserve keyboard confirmation and fit desktop and narrow screens", async ({ page }) => {
  test.setTimeout(60000); await mkdir(".impeccable/review/invitations", { recursive: true });
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 }); await open(page); await review(page); await confirmJoin(page);
      await page.keyboard.press("Shift+Tab"); await expect(page.getByRole("button", { name: "Confirm joining team", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator(".invitation-page").screenshot({ path: `.impeccable/review/invitations/${theme}-${width}-join.png` });
      await open(page, "invitation-owner");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator("main").screenshot({ path: `.impeccable/review/invitations/${theme}-${width}-owner.png` });
    }
  }
  expect(errors).toEqual([]);
});

test("the guided join layout keeps invitation entry and sign-in usable in both themes at desktop and mobile sizes", async ({ page }) => {
  test.setTimeout(60000);
  await mkdir(".impeccable/review/join-redesign", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    for (const width of [1440, 1024, 700, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const scenario of ["invitation-join", "invitation-signed-out"]) {
        await open(page, scenario);
        await expect(page.getByRole("heading", { name: "Join a team", exact: true })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const intro = await page.locator(".join-intro").boundingBox();
        const task = await page.locator(".join-task").boundingBox();
        expect(intro).not.toBeNull(); expect(task).not.toBeNull();
        if (width > 700) expect(intro!.x + intro!.width).toBeLessThan(task!.x);
        else expect(intro!.y + intro!.height).toBeLessThan(task!.y);
        const action = scenario === "invitation-join" ? page.getByRole("button", { name: "Review invitation", exact: true }) : page.getByRole("link", { name: "Sign in", exact: true });
        await expect(action).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
        await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
        await page.locator(".join-illustration").evaluate(svg => svg.getAnimations({ subtree: true }).forEach(animation => animation.finish()));
        await page.locator(".invitation-page").screenshot({ path: `.impeccable/review/join-redesign/${theme}-${width}-${scenario}.png` });
      }
    }
  }
  expect(errors).toEqual([]);
});

test("the team illustration plays once, settles and has a static reduced-motion alternative without inspecting an invitation", async ({ page }) => {
  await mkdir(".impeccable/review/join-redesign/motion", { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    await open(page);
    const illustration = page.locator(".join-illustration");
    await expect(illustration).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const animations = await illustration.evaluate(svg => svg.getAnimations({ subtree: true }).map(animation => ({ duration: animation.effect?.getComputedTiming().endTime, iterations: animation.effect?.getTiming().iterations })));
    if (reducedMotion === "reduce") expect(animations).toHaveLength(0);
    else {
      expect(animations).toHaveLength(4);
      for (const animation of animations) { expect(animation.iterations).toBe(1); expect(animation.duration as number).toBeLessThanOrEqual(3500); }
      for (const time of [0, 700, 1400, 2400]) {
        await illustration.evaluate((svg, currentTime) => svg.getAnimations({ subtree: true }).forEach(animation => { animation.pause(); animation.currentTime = currentTime; }), time);
        await illustration.screenshot({ path: `.impeccable/review/join-redesign/motion/frame-${time}.png` });
      }
    }
    const newcomer = illustration.locator(".join-art-newcomer");
    await expect(newcomer).toHaveCSS("opacity", "1");
    await expect(newcomer).toHaveCSS("transform", reducedMotion === "reduce" ? "none" : "matrix(1, 0, 0, 1, 0, 0)");
    await expect(illustration.locator(".join-art-confirmed")).toHaveCSS("opacity", "1");
    await illustration.screenshot({ path: `.impeccable/review/join-redesign/motion/${reducedMotion}-settled.png` });
    await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
    await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  }
});

test("desktop illustration keeps its invitation, drag, keyboard and touch interactions without membership requests", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const envelope = page.getByRole("button", { name: "Animate invitation handoff", exact: true });
  const teammate = page.getByRole("button", { name: "Move teammate in illustration", exact: true });
  const bounds = await page.locator(".join-illustration").boundingBox();
  expect(bounds!.width).toBeGreaterThanOrEqual(300);
  expect(bounds!.width).toBeLessThanOrEqual(380);
  expect(bounds!.height).toBeGreaterThanOrEqual(110);
  await envelope.click();
  await expect(page.getByRole("button", { name: "Review invitation", exact: true })).toBeInViewport();
  await teammate.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => page.locator(".join-art-drag-target").evaluate(element => getComputedStyle(element).transform)).toBe("matrix(1, 0, 0, 1, -16, 0)");
  await page.keyboard.press("Enter");
  expect(await page.locator(".join-illustration").evaluate(svg => svg.getAnimations({ subtree: true }).some(animation => Number(animation.currentTime) < 1000))).toBe(true);
  await expect(page.locator(".join-ascii")).toHaveAttribute("aria-hidden", "true");
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await expect(page.getByLabel("Private invitation link or code", { exact: true })).toHaveValue(syntheticToken);
  const target = await teammate.boundingBox();
  await page.mouse.move(target!.x + target!.width / 2, target!.y + target!.height / 2);
  await page.mouse.down();
  await page.mouse.move(target!.x + target!.width / 2 - 40, target!.y + target!.height / 2 + 20, { steps: 5 });
  expect(await page.locator(".join-art-drag-target").evaluate(element => getComputedStyle(element).transform)).not.toBe("matrix(1, 0, 0, 1, 0, 0)");
  await page.mouse.up();
  await expect.poll(() => page.locator(".join-art-drag-target").evaluate(element => getComputedStyle(element).transform)).toBe("matrix(1, 0, 0, 1, 0, 0)");
  await expect(page.getByRole("button", { name: /play|pause|replay/i })).toHaveCount(0);
  const touchContext = await browser.newContext({ viewport: { width: 1024, height: 900 }, hasTouch: true });
  try {
    const touchPage = await touchContext.newPage();
    await open(touchPage);
    await touchPage.getByRole("button", { name: "Animate invitation handoff", exact: true }).tap();
    await expect(touchPage.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
    await expect(touchPage.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
    await expect(touchPage.getByLabel("Private invitation link or code", { exact: true })).toHaveValue(syntheticToken);
  } finally { await touchContext.close(); }
});

test("the join page fits the viewport with the auth grain texture through entry, sign-in and invitation review", async ({ page }) => {
  test.setTimeout(120000);
  await mkdir(".impeccable/review/join-fit", { recursive: true });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    for (const [width, height] of [[1440, 900], [1024, 650], [768, 600], [700, 900], [390, 844], [375, 667], [320, 568]]) {
      await page.setViewportSize({ width, height });
      for (const state of ["entry", "signed-out", "review", "already-member"]) {
        await open(page, state === "signed-out" ? "invitation-signed-out" : state === "already-member" ? "invitation-already-member" : "invitation-join");
        // Exclude the test harness's banner and controls to measure the actual shipped page.
        await page.addStyleTag({ content: ".invitation-fixture-label, .invitation-fixture-controls { display: none !important; }" });
        if (state === "review") await review(page);
        if (state === "already-member") {
          await page.getByRole("button", { name: "Review invitation", exact: true }).click();
          await expect(page.getByRole("heading", { name: "You’re already on the team", exact: true })).toBeFocused();
        }
        await page.evaluate(() => document.fonts.ready);
        const fit = await page.locator(".invitation-page").evaluate(main => {
          const task = main.querySelector<HTMLElement>(".join-task")!;
          const texture = getComputedStyle(main.querySelector(".text-panel")!, "::before");
          return { pageFits: document.documentElement.scrollHeight <= innerHeight + 1, widthFits: document.documentElement.scrollWidth <= innerWidth, formFits: task.scrollHeight <= task.clientHeight + 1, texture: texture.backgroundImage.includes("/textures/grain.svg"), blend: texture.mixBlendMode, opacity: texture.opacity };
        });
        expect.soft(fit, `${theme} ${width}x${height} ${state}`).toEqual({ pageFits: true, widthFits: true, formFits: true, texture: true, blend: "overlay", opacity: "0.32" });
        await expect(page.locator(".join-task")).toHaveCSS("overflow-y", "visible");
        if (width <= 700) {
          await expect(page.locator(".join-scene")).toBeHidden();
          await expect(page.getByRole("button", { name: "Animate invitation handoff", exact: true })).toHaveCount(0);
          if (state === "review") {
            const placement = await page.locator(".join-task").evaluate(task => {
              const layout = task.closest(".join-layout")!.getBoundingClientRect();
              const form = task.getBoundingClientRect();
              return { above: form.top - layout.top, below: layout.bottom - form.bottom, left: form.left, right: innerWidth - form.right };
            });
            expect.soft(Math.abs(placement.above - placement.below), `${theme} ${width}x${height}: vertically centered review`).toBeLessThanOrEqual(2);
            expect(placement.left).toBeGreaterThanOrEqual(24);
            expect(placement.right).toBeGreaterThanOrEqual(24);
          }
        } else if (height > 650) await expect(page.locator(".join-scene")).toBeVisible();
        for (const control of await page.locator(".join-task a, .join-task button, .join-task input").all()) {
          if (!await control.isVisible()) continue;
          const box = await control.boundingBox();
          expect.soft(box!.y, "form controls remain below the header").toBeGreaterThanOrEqual(56);
          expect.soft(box!.y + box!.height, `${theme} ${width}x${height} ${state}: visible control`).toBeLessThanOrEqual(height + 1);
        }
        await page.locator(".join-illustration").evaluateAll(svgs => svgs.forEach(svg => svg.getAnimations({ subtree: true }).forEach(animation => animation.finish())));
        await page.screenshot({ path: `.impeccable/review/join-fit/${theme}-${width}x${height}-${state}.png` });
      }
    }
  }
});

test("join preserves the workspace card, bottom-only ASCII story and auth brand lockup with a working theme toggle", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "invitation-signed-out");
  await page.addStyleTag({ content: ".invitation-fixture-label, .invitation-fixture-controls { display: none !important; }" });
  await expect(page.locator("svg.join-illustration")).toBeHidden();
  await expect(page.locator(".join-art-window")).toHaveCount(3);
  await expect(page.getByText("Tap the invite. Drag a teammate.", { exact: true })).toHaveCount(0);
  const lockup = await page.locator(".join-brand-lockup").evaluate(element => {
    const icon = element.querySelector("svg")!.getBoundingClientRect();
    const name = element.querySelector("span")!.getBoundingClientRect();
    return { gap: name.left - icon.right, size: getComputedStyle(element).fontSize, text: (element as HTMLElement).innerText };
  });
  expect(lockup.gap).toBe(-4);
  expect(lockup.size).toBe("17px");
  expect(lockup.text).toContain("'s ReproRelay");
  const background = await page.locator(".join-ascii").boundingBox();
  const main = await page.locator(".invitation-page").boundingBox();
  expect(background!.y).toBeGreaterThan(main!.y + main!.height * .7);
  expect(background!.y + background!.height).toBeCloseTo(main!.y + main!.height, 0);
  await expect(page.locator(".join-film-report")).toContainText("REPORT / navigation");
  await expect(page.locator(".join-film-evidence")).toContainText("EVIDENCE / recorded");
  await expect(page.locator(".join-steps")).toBeHidden();
  const home = page.getByRole("link", { name: "Back to home", exact: true });
  const before = await home.boundingBox();
  expect(before!.height).toBeGreaterThanOrEqual(44);
  expect((await page.locator(".theme-toggle").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await page.locator(".theme-toggle").boundingBox())!.width).toBeGreaterThanOrEqual(44);
  for (const theme of ["dark", "light"]) {
    const target = page.getByRole("button", { name: `Switch to ${theme} theme`, exact: true });
    if (await target.count()) await target.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator("svg.join-illustration")).toBeHidden();
  }
  await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
  await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
  await open(page);
  await page.addStyleTag({ content: ".invitation-fixture-label, .invitation-fixture-controls { display: none !important; }" });
  expect(await page.getByRole("link", { name: "Back to home", exact: true }).boundingBox()).toEqual(before);
  await expect(page.locator(".join-task").getByRole("link", { name: "Back to home", exact: true })).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await page.locator(".join-ascii").evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await page.getByRole("link", { name: "R's ReproRelay, home", exact: true }).click();
  await expect(page).toHaveURL(base);
});

test("the bottom ASCII film tells its story without clipping character heads on desktop and mobile", async ({ page }) => {
  test.setTimeout(60000);
  await mkdir(".impeccable/review/join-film", { recursive: true });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
    for (const [width, height] of [[1440, 900], [768, 600], [390, 844], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await open(page);
      await page.addStyleTag({ content: ".invitation-fixture-label, .invitation-fixture-controls { display: none !important; }" });
      await page.evaluate(() => document.fonts.ready);
      const film = page.locator(".join-ascii");
      const skyline = await film.boundingBox();
      expect(skyline!.x).toBe(0);
      expect(skyline!.width).toBe(width);
      const factories = await page.locator(".join-film-factory").evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top));
      expect(factories).toHaveLength(4);
      expect(Math.max(...factories) - Math.min(...factories)).toBeGreaterThan(40);
      await expect(page.locator(".join-ascii-detail")).toHaveCount(8);
      const ambient = await page.locator(".join-ascii-ambient").evaluate(element => ({ opacity: Number(getComputedStyle(element).opacity), top: element.getBoundingClientRect().top }));
      expect(ambient.opacity).toBeLessThan(.1);
      expect(ambient.top).toBeLessThan(skyline!.y);
      for (const time of [1400, 6800, 13000, 17500]) {
        await film.evaluate((element, value) => element.getAnimations({ subtree: true }).forEach(animation => { animation.pause(); animation.currentTime = value; }), time);
        const bounds = await film.boundingBox();
        for (const actor of await page.locator(".join-film-actor, .join-film-team-review").all()) {
          const box = await actor.boundingBox();
          expect(box!.y).toBeGreaterThanOrEqual(bounds!.y + bounds!.height * .18);
          expect(box!.y + box!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height);
        }
        await expect(page.locator(".join-film-approved")).toHaveCSS("opacity", time < 7600 ? "0" : "1");
        await expect(page.locator(".join-film-replay")).toHaveCSS("opacity", time >= 12200 && time < 16000 ? "1" : "0");
        await expect(page.locator(".join-film-evidence")).toHaveCSS("opacity", time >= 16000 ? "1" : "0");
        await film.screenshot({ path: ".impeccable/review/join-film/" + theme + "-" + width + "-" + time + ".png" });
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      expect(await film.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
      await expect(page.locator(".join-film-evidence")).toHaveCSS("opacity", "1");
      await film.screenshot({ path: ".impeccable/review/join-film/" + theme + "-" + width + "-reduced.png" });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.getByLabel("Private invitation link or code", { exact: true }).focus();
      expect(await film.evaluate(element => element.getAnimations({ subtree: true }).every(animation => animation.playState === "paused"))).toBe(true);
      await expect(page.getByLabel("Invitation inspections", { exact: true })).toHaveText("0");
      await expect(page.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
    }
  }
});

test("mobile join keeps spacious controls, no internal scrollbar and a neutral touch checkbox", async ({ page, browser }) => {
  for (const [width, height] of [[390, 844], [375, 667], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await open(page);
    await page.addStyleTag({ content: ".invitation-fixture-label, .invitation-fixture-controls { display: none !important; }" });
    const dimensions = await page.locator(".join-task").evaluate(element => {
      const heading = getComputedStyle(element.querySelector(".panel-heading")!);
      const content = getComputedStyle(element.querySelector(".panel-content")!);
      const input = element.querySelector<HTMLInputElement>("#invitation-secret")!;
      return { headingPadding: parseFloat(heading.paddingTop), sidePadding: parseFloat(content.paddingLeft), font: getComputedStyle(input).fontSize, inputHeight: input.getBoundingClientRect().height, gap: parseFloat(getComputedStyle(element.querySelector("fieldset")!).gap), overflow: getComputedStyle(element).overflowY };
    });
    expect(dimensions.headingPadding).toBeGreaterThanOrEqual(24);
    expect(dimensions.sidePadding).toBeGreaterThanOrEqual(24);
    expect(dimensions.inputHeight).toBeGreaterThanOrEqual(48);
    expect(dimensions.gap).toBeGreaterThanOrEqual(20);
    expect(dimensions.font).toBe("16px");
    expect(dimensions.overflow).toBe("visible");
    const form = await page.locator(".join-task").boundingBox();
    expect(form!.x).toBeGreaterThanOrEqual(24);
    expect(width - form!.x - form!.width).toBeGreaterThanOrEqual(24);
    await expect(page.locator(".join-task .text-panel")).toHaveCSS("opacity", "1");
    for (const art of await page.locator(".join-ascii-detail").all()) {
      const box = await art.boundingBox();
      expect(box!.x).toBeLessThan(width);
      expect(box!.x + box!.width).toBeGreaterThan(0);
    }
    expect((await page.getByRole("button", { name: "Review invitation", exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const mobile = await touch.newPage();
    for (const theme of ["light", "dark"]) {
      await mobile.addInitScript(value => localStorage.setItem("reprorelay-theme", value), theme);
      await open(mobile);
      await mobile.addStyleTag({ content: ".invitation-fixture-label, .invitation-fixture-controls { display: none !important; }" });
      await review(mobile);
      const label = mobile.locator(".invitation-preview .attestation"), checkbox = label.getByRole("checkbox");
      await expect(label).toHaveCSS("-webkit-tap-highlight-color", "rgba(0, 0, 0, 0)");
      await expect(checkbox).toHaveCSS("-webkit-tap-highlight-color", "rgba(0, 0, 0, 0)");
      await checkbox.tap();
      await expect(checkbox).toBeChecked();
      await expect(label).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(mobile.getByRole("button", { name: "Join this team", exact: true })).toBeEnabled();
      await label.tap();
      await expect(checkbox).not.toBeChecked();
      await checkbox.press("Space");
      await expect(checkbox).toBeChecked();
      await expect(checkbox).toBeFocused();
      await expect(checkbox).toHaveCSS("outline-style", "solid");
      await expect(checkbox).toHaveCSS("outline-width", "2px");
      await expect(mobile.getByLabel("Invitation mutations", { exact: true })).toHaveText("0");
    }
  } finally { await touch.close(); }
});

test("the real public invitation landing renders without redirecting anonymous users or accepting anything", async ({ request }) => {
  const response = await request.get("http://127.0.0.1:3101/join", { maxRedirects: 0 });
  expect(response.status()).toBe(200); expect(await response.text()).toContain("Join a team");
});
