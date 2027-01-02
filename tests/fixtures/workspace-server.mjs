// Test-only static server. No application route, credentials, or authentication bypass.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const outdir = "artifacts/workspace-fixture";
const port = Number(process.env.REPRORELAY_UI_FIXTURE_PORT || 3103);
execFileSync("bun", ["build", "tests/fixtures/workspace.tsx", "--target", "browser", "--outdir", outdir, "--define", 'process.env.NODE_ENV="production"'], { stdio: "pipe" });
const strictOutdir = "artifacts/invitation-strict-fixture";
execFileSync("bun", ["build", "tests/fixtures/invitation-strict.tsx", "--target", "browser", "--outdir", strictOutdir, "--define", 'process.env.NODE_ENV="development"'], { stdio: "pipe" });
const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic workspace test fixture</title><link rel="stylesheet" href="/workspace.css"></head><body><div id="root"></div><script type="module" src="/workspace.js"></script></body></html>';
const assets = new Map([
  ["/workspace.js", [join(outdir, "workspace.js"), "text/javascript"]],
  ["/invitation-strict.js", [join(strictOutdir, "invitation-strict.js"), "text/javascript"]],
  ["/workspace.css", ["src/app/workspace.css", "text/css"]],
  ["/synthetic-video-metadata.json", ["artifacts/replay-video/synthetic/metadata.json", "application/json"]],
  ["/vendor/radix.css", ["node_modules/@radix-ui/themes/styles.css", "text/css"]],
  ["/account-widgets.css", ["src/app/account/widgets.css", "text/css"]],
  ["/otp-input.css", ["src/components/ui/otp-input.css", "text/css"]],
  ["/reprorelay-mark.svg", ["public/reprorelay-mark.svg", "image/svg+xml"]],
  ["/textures/grain.svg", ["public/textures/grain.svg", "image/svg+xml"]],
  ...["hanken-grotesk-latin-400.woff2", "hanken-grotesk-latin-600.woff2", "commit-mono-v143.woff2"].map((name) => [`/fonts/${name}`, [`public/fonts/${name}`, "font/woff2"]]),
]);
const widgetCss = "node_modules/@workos-inc/widgets/dist/css";
for (const name of readdirSync(widgetCss, { recursive: true })) {
  if (typeof name === "string" && name.endsWith(".css")) assets.set(`/vendor/widgets/${name.replaceAll("\\", "/")}`, [join(widgetCss, name), "text/css"]);
}

createServer((request, response) => {
  const path = new URL(request.url || "/", "http://127.0.0.1:3103").pathname;
  response.setHeader("Cache-Control", "no-store");
  if (path === "/") {
    if (new URL(request.url, "http://127.0.0.1").searchParams.get("scenario") === "invitation-strict") {
      response.writeHead(200, { "Content-Type": "text/html" });
      response.end(html.replace('/workspace.js', '/invitation-strict.js'));
      return;
    }
    const widgets = new URL(request.url, "http://127.0.0.1").searchParams.get("scenario") === "account-widgets";
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(widgets ? html.replace('<link rel="stylesheet" href="/workspace.css">', '<link rel="stylesheet" href="/vendor/radix.css"><link rel="stylesheet" href="/vendor/widgets/styles/styles.css"><link rel="stylesheet" href="/workspace.css"><link rel="stylesheet" href="/account-widgets.css"><link rel="stylesheet" href="/otp-input.css">') : html);
    return;
  }
  const asset = assets.get(path);
  if (!asset) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { "Content-Type": asset[1] });
  response.end(readFileSync(asset[0]));
}).listen(port, "127.0.0.1");
