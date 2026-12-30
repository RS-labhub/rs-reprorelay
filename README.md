# R's ReproRelay

**A team-based, review-gated reproduction factory.** Turn “it's broken” into an approved browser plan,
repeatable assertion outcomes, and a patch proposal a teammate can review.

> Status: **foundation and initial team shell implemented, not the finished product.** The authenticated `/app` shell supports team creation/switching, role context, and a copyable team ID using the user-approved Evidence Workspace design.
> Reports, bounded plans, independent approval, Worker pairing, run inspection, private-evidence controls, stored-proposal review and same-target Verification are implemented in source with local regressions; the current backend functions/schema were synced to the existing Convex cloud development backend on 2026-12-30.
> Next.js stays local, workers and Anchor stay disabled, and direct authenticated two-user backend checks, real pairing, storage and execution verification remain incomplete.

See **[Local development completion](docs/LOCAL-DEVELOPMENT-STATUS.md)** for what is locally implemented, what still needs development or a policy decision, and which remaining TODOs are live-service gates rather than local code work.

bug fix I worked on in the Daytona codebase, which was also an important moment at the beginning of my open source journey.

The issue involved repository cloning failing when a Git provider was hosted without HTTPS. The existing implementation assumed HTTPS when generating clone URLs, which caused failures for self-hosted providers running over HTTP. I worked on improving the URL construction logic so that the correct protocol could be determined and passed when building the clone URL. This required adjusting how the provider parsed repository URLs and how the clone URL helper generated the final repository address.

The implementation touched multiple provider paths and had to work consistently across different Git providers. During review, maintainers suggested a cleaner architectural approach: instead of embedding protocol logic in the repository object, the Git provider itself should decide which protocol to pass when constructing the clone URL. I reworked the implementation to follow that design, refined the function signature for the clone URL generator, and ensured the logic stayed consistent with how providers infer protocol from their API configuration.

After iterating on the feedback and fixing some failing tests, the change was approved and merged. What made this contribution memorable was the learning experience. The review process pushed me to think more about how changes affect the overall architecture of a codebase, not just the immediate bug. It also gave me valuable insight into maintainers’ expectations around readability, testing, and clean abstractions, which has shaped how I approach open source contributions since then.

## Start locally

Use Bun for package management and scripts, with Node **24 LTS** (or Node 22.22+) for Node-based tools. The current workstation's Node 22.20 runs the checks, but an upstream Mastra dependency requests 22.22+; upgrade before continuing development.

```powershell
cd D:\Rohan_Coding_Journey\Web_Development\build-break\rs-reprorelay
bun install
if (-not (Test-Path .env) -and -not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
bun run connections
bun run dev
```

Open <http://localhost:3000/app> for the authenticated team workspace, or <http://localhost:3000/sign-in> to sign in.
`/` intentionally retains its JSON foundation status; successful authentication now returns to `/app`.
`/api/health` boots without any vendor keys. Fill `.env.local` privately; never paste credentials into chat.
Follow **[docs/CONNECTIONS.md](docs/CONNECTIONS.md)** for WorkOS, Convex, Entire and Anchor setup.
Read **[docs/CLOUD-DEVELOPMENT.md](docs/CLOUD-DEVELOPMENT.md)** for the current local-frontend/cloud-backend mode and the real two-user UI acceptance matrix.
Read **[docs/TEAM-INVITATIONS.md](docs/TEAM-INVITATIONS.md)** for owner invitations and signed-in acceptance; their separately approved installation and operator-observed membership UI checks are recorded, while direct authenticated backend denial and natural expiry remain unverified.
Read **[docs/WORKER-PAIRING-TESTING.md](docs/WORKER-PAIRING-TESTING.md)** to try the worker pairing screen and run no-spend tests without starting an execution worker.
Read **[docs/RUN-INSPECTION.md](docs/RUN-INSPECTION.md)** for the Runs section, observation meanings, bounded audit windows, synthetic preview, and the separate backend-sync gate.
Read **[docs/PRIVATE-EVIDENCE.md](docs/PRIVATE-EVIDENCE.md)** for local-only private-evidence upload/view/redaction/review controls, quarantine and explicit team-sharing rules, expiry/deletion, synthetic tests and the separate running-backend verification gate.
Read **[docs/PROPOSAL-REVIEW.md](docs/PROPOSAL-REVIEW.md)** for stored inert diffs, exact evidence/base-revision review, independent decisions, synthetic tests and the separate live-review gate.
Read **[docs/VERIFICATION.md](docs/VERIFICATION.md)** for the same-target verification extension, copied assertions, new independent approval, recorded comparisons and separate execution gates.
No cloud deployment or paid browser run happens at startup.

## What's implemented

- Next.js App Router + strict TypeScript, a lockfile, linting and test scripts.
- Convex schema, tenant-scoped queries/mutations, audit events, immutable run plans, independent approvals,
  single claims, five-minute execution leases, cancellation and expiry handling.
- Owner/admin/developer/viewer RBAC, last-owner protection and target authorization attestation.
- WorkOS sign-in/callback/sign-out routes, JWT validation configuration and the mounted authenticated Convex provider at `/app`.
- Developer-first team shell with database-backed memberships, explicit team creation, switching, complete/copyable team IDs, and loading/session/error/empty states.
- Self-hosted Hanken Grotesk and Commit Mono, responsive navigation, and locally adapted Watermelon/Vengeance primitives with source/license records in `docs/COMPONENT-SOURCES.md`.
- Compact shared Radix-backed team dropdown above navigation, complete account names with visual ellipsis, a monochrome SVG app mark/favicon, and a persistent light/neutral-charcoal theme toggle.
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
| `bun run test:pipeline` | Opt-in real local browser + in-memory Convex lifecycle regression, no vendor calls; requires a local browser and free port 3100 |
| `bun run factory:once` | Disabled without `--execute` and all execution opt-ins; not a pairing-only test command |

For bundled Chromium, run `bunx playwright install chromium`. To use installed Chrome instead:

```powershell
$env:REPRORELAY_BROWSER_CHANNEL='chrome'
bun run build
bun run test:browser
```

For the separate no-spend local browser/backend-contract pipeline, run `bun run test:pipeline` after the browser suite has stopped.
See [docs/LOCAL-PIPELINE.md](docs/LOCAL-PIPELINE.md) for its five scenarios, explicit test-only destination mapping, ignored artifacts and limits.

## Repository map

```text
AGENTS.md / instructions.md   Engineering contract and delivery phases
PRODUCT.md                   Confirmed Impeccable product context
docs/                        Architecture, connections, security, next slices
convex/                      Persistent teams, RBAC, reports, runs, proposals
src/app/                     HTTP status, WorkOS auth and workspace routes
src/components/              Authenticated provider, team shell, accessible UI primitives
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
