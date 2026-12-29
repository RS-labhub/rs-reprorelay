# R's ReproRelay

**A team-based, review-gated reproduction factory.** Turn “it's broken” into an approved browser plan,
repeatable assertion outcomes, and a patch proposal a teammate can review.

> Status: **foundation implemented, not the finished product.** The app currently serves JSON status,
> health, authentication routes and a session-authenticated workspace endpoint. The designed team dashboard,
> report composer, shared evidence viewer and model-generated patch proposals are the next slices.

## Start locally

Use Bun for package management and scripts, with Node **24 LTS** (or Node 22.22+) for Node-based tools. The current workstation's Node 22.20 runs the checks, but an upstream Mastra dependency requests 22.22+; upgrade before continuing development.

```powershell
cd D:\Rohan_Coding_Journey\Web_Development\build-break\rs-reprorelay
bun install
if (-not (Test-Path .env) -and -not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
bun run connections
bun run dev
```

Open <http://localhost:3000>. `/` intentionally returns foundation status, not a fake dashboard.
`/api/health` boots without any vendor keys. Fill `.env.local` privately; never paste credentials into chat.
Follow **[docs/CONNECTIONS.md](docs/CONNECTIONS.md)** for WorkOS, Convex, Entire and Anchor setup.
No cloud deployment or paid browser run happens at startup.

## What's implemented

- Next.js App Router + strict TypeScript, a lockfile, linting and test scripts.
- Convex schema, tenant-scoped queries/mutations, audit events, immutable run plans, independent approvals,
  single claims, five-minute execution leases, cancellation and expiry handling.
- Owner/admin/developer/viewer RBAC, last-owner protection and target authorization attestation.
- WorkOS sign-in/callback/sign-out routes, JWT validation configuration and a ready-to-mount Convex auth provider.
- Authenticated `/api/workspace` GET to list your teams and same-origin POST `{ "name": "My team" }` to create one.
  Convex derives ownership from the verified identity, not a client-supplied role.
- Mastra deterministic plan-validation workflow, tested locally without a model or provider key.
- Anchor REST adapter + Playwright CDP runner, explicit spending opt-in, bounded sessions and cleanup in `finally`.
- Patch-proposal storage and independent review. **Accepted ≠ applied.** No code-writing/merge/deploy tool exists.
- Entire's generated OpenCode plugin, project instructions, Impeccable, upstream skills and build log.
- Portable `.devcontainer/devcontainer.json`. **No Daytona account, SDK or sandbox is provisioned.**

## Factory flow

```text
report → immutable plan → independent admin approval → queued
       → local operator claims run → Anchor browser → assertion outcomes
       → evidence review → inert patch proposal → independent review
```

The local fixture demonstrates the core before/after: the same approved actions produce **$58 instead of $78** on a deliberately buggy checkout and **$78** on its fixed version. It uses synthetic data and local Chrome,
not Anchor, Convex production data, or a real payment system.

## Commands

| Command | Purpose |
| --- | --- |
| `bun run dev` | Next.js, loopback port 3000 |
| `bun run convex:dev` | Sync and watch the currently selected Convex development deployment |
| `bun run convex:local` | Select a local Convex deployment, then start it and watch; changes the selected deployment |
| `bun run convex:codegen` | Normal codegen after configuring a backend |
| `bun run convex:codegen:offline` | Bootstrap official installed templates without a backend |
| `bun run connections` | Presence-only diagnostic; no secrets/API calls/spend |
| `bun run check` | Lint, TypeScript, unit + Convex mock integration tests |
| `bun run build` | Production build |
| `bun run test:browser` | Local fixture and production HTTP smoke tests; build first |
| `bun run factory:once` | Claim and execute one approved cloud-browser run; explicit opt-in required |

For bundled Chromium, run `bunx playwright install chromium`. To use installed Chrome instead:

```powershell
$env:REPRORELAY_BROWSER_CHANNEL='chrome'
bun run build
bun run test:browser
```

## Repository map

```text
AGENTS.md / instructions.md   Engineering contract and delivery phases
PRODUCT.md                   Confirmed Impeccable product context
docs/                        Architecture, connections, security, next slices
convex/                      Persistent teams, RBAC, reports, runs, proposals
src/app/                     HTTP status, WorkOS auth and workspace routes
src/components/              Authenticated Convex provider for the next UI slice
src/lib/domain/              Typed plans and permission matrix
src/lib/integrations/        Anchor API and network policies
src/lib/factory/             Bounded browser runner
src/mastra/                  Registered deterministic workflow
scripts/                     Operator worker, diagnostics and synthetic fixture
tests/                       Domain, Convex integration and browser evidence
.devcontainer/               Local/Daytona-compatible development environment
.entire/ + .opencode/plugin/  Installed Entire integration
```

## Safety and current limits

Only approved **public HTTPS origins**, stable `data-testid` selectors and GET/HEAD network traffic are supported
for cloud runs. Arbitrary JS, credentials, file uploads, mutating requests, purchases, deployment and auto-apply
are not implemented. Cloud browsers cannot see localhost. Screenshots stay private in ignored local folders.
Read [docs/SECURITY.md](docs/SECURITY.md) before enabling Anchor; this is not production-hardened.

No Git commit, remote, push, public deployment or hackathon submission has been created.
Entire checkpoints require a first commit; the owner should review and authorize that separately.
