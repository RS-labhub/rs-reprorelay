// Real WorkOS + Convex acceptance, with interactive sign-in and one isolated team.
// No credentials, session exports, screenshots, traces, request bodies or record IDs are recorded.
import { chromium } from "playwright";

if (process.env.REPRORELAY_LIVE_RENAME_APPROVED !== "true") {
  console.error("Live rename check requires explicit approval to create and rename one isolated development team.");
  process.exit(2);
}

const origin = "http://localhost:3000";
const label = `Rename acceptance ${new Date().toISOString().replaceAll(/[^0-9]/g, "")}`;
const updated = `${label} updated`;
let browser;
let stage = "open browser";
let pageErrors = 0;
let convexErrors = 0;

try {
  browser = await chromium.launch({ channel: "chrome", headless: false });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", () => { pageErrors++; });
  page.on("console", message => { if (message.type() === "error" && message.text().includes("[CONVEX")) convexErrors++; });
  await page.goto(`${origin}/app`);
  console.log("Sign in normally in the opened Chrome window. Waiting up to five minutes; credentials stay in the browser.");
  stage = "wait for real signed-in workspace";
  const create = page.getByRole("button", { name: "Create team", exact: true });
  await create.waitFor({ state: "visible", timeout: 300_000 });
  if (new URL(page.url()).origin !== origin) throw new Error("Unexpected application origin");

  stage = "create one isolated team";
  await create.click();
  await page.getByRole("textbox", { name: "Team name", exact: true }).fill(label);
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: label, exact: true }).waitFor({ timeout: 30_000 });
  const beforeId = await page.locator(".technical-value").textContent();
  if (!beforeId) throw new Error("Team context missing");

  stage = "save real inline rename";
  await page.getByRole("button", { name: "Rename team", exact: true }).click();
  const editor = page.getByRole("form", { name: "Rename team", exact: true });
  await editor.getByRole("textbox", { name: "Team name", exact: true }).fill(updated);
  await editor.getByRole("button", { name: "Save name", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: updated, exact: true }).waitFor({ timeout: 30_000 });
  await editor.waitFor({ state: "hidden", timeout: 30_000 });

  stage = "verify persisted name after reload";
  await page.reload();
  await page.getByRole("heading", { level: 1, name: updated, exact: true }).waitFor({ timeout: 30_000 });
  await page.getByRole("heading", { name: "Your team permissions", exact: true }).waitFor();
  const afterId = await page.locator(".technical-value").textContent();
  if (afterId !== beforeId) throw new Error("Team identity changed");
  if ((await page.locator(".team-details .role-badge").textContent())?.trim() !== "owner") throw new Error("Owner membership changed");
  if (pageErrors || convexErrors) throw new Error("Application console errors occurred");

  console.log(JSON.stringify({ realSignedInUi: "passed", createdIsolatedTeams: 1, renamedTeams: 1, persistedAfterReload: true, sameTeamIdentityAndOwnerRole: true, testTeamRetained: true, pageErrors, convexErrors }));
} catch {
  // A lost mutation response can be ambiguous. Never retry, undo or delete records automatically.
  console.error(JSON.stringify({ realSignedInUi: "not verified", stage, automaticRetry: false, automaticCleanup: false, providerDetails: "withheld" }));
  process.exitCode = 1;
} finally {
  await browser?.close();
}
