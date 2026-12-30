// Test-only static server. No application route, credentials, or authentication bypass.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const outdir = "artifacts/workspace-fixture";
const port = Number(process.env.REPRORELAY_UI_FIXTURE_PORT || 3103);
execFileSync("bun", ["build", "tests/fixtures/workspace.tsx", "--target", "browser", "--outdir", outdir, "--define", 'process.env.NODE_ENV="production"'], { stdio: "pipe" });
const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic workspace test fixture</title><link rel="stylesheet" href="/workspace.css"></head><body><div id="root"></div><script type="module" src="/workspace.js"></script></body></html>';
const assets = new Map([
  ["/workspace.js", [join(outdir, "workspace.js"), "text/javascript"]],
  ["/workspace.css", ["src/app/workspace.css", "text/css"]],
  ["/reprorelay-mark.svg", ["public/reprorelay-mark.svg", "image/svg+xml"]],
  ...["hanken-grotesk-latin-400.woff2", "hanken-grotesk-latin-600.woff2", "commit-mono-v143.woff2"].map((name) => [`/fonts/${name}`, [`public/fonts/${name}`, "font/woff2"]]),
]);

createServer((request, response) => {
  const path = new URL(request.url || "/", "http://127.0.0.1:3103").pathname;
  response.setHeader("Cache-Control", "no-store");
  if (path === "/") { response.writeHead(200, { "Content-Type": "text/html" }); response.end(html); return; }
  const asset = assets.get(path);
  if (!asset) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { "Content-Type": asset[1] });
  response.end(readFileSync(asset[0]));
}).listen(port, "127.0.0.1");
