# Hackathon log

- **Project:** R's ReproRelay
- **Event:** Build Break
- **What it does:** Local-first team reproduction factory foundation with approved browser plans, role-based access, assertion outcomes and inert patch proposals.
- **Live app:** not deployed
- **Repo:** none
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, workos, mastra, entire, anchorbrowser
- **Convex features:** schema, tables, indexes, queries, mutations
- **Auth:** WorkOS
- **AI models:** none
- **Started:** 2026-12-29T08:20:21Z
- **Last updated:** 2026-12-29T12:13:40Z

## Partner evidence

- **Convex:** team-scoped schema, RBAC, audit events, immutable plans and run leases; mock integration tests pass, backend deployment/authentication not verified (`convex/schema.ts`, `convex/lib/auth.ts`, `convex/teams.ts`, `convex/runs.ts`, `tests/convex/factory.test.ts`).
- **WorkOS:** AuthKit routes, session-authenticated workspace API and JWT validation wired; account setup/sign-in verification pending (`src/proxy.ts`, `src/app/sign-in/route.ts`, `src/app/api/workspace/route.ts`, `convex/auth.config.ts`).
- **Mastra:** registered deterministic plan-validation workflow exercised locally without model calls (`src/mastra/index.ts`, `src/mastra/workflows/reproduction.ts`, `tests/unit/workflow.test.ts`).
- **Entire:** build tooling, enabled OpenCode integration with automatic checkpoint uploads disabled; no first commit/checkpoint verification yet (`.entire/settings.json`, `.opencode/plugin/entire.ts`).
- **Anchor Browser:** REST session/CDP execution adapter, bounded sessions and cleanup wired but paid execution disabled; lifecycle tested with mocks, no paid browser session created (`src/lib/integrations/anchor.ts`, `src/lib/factory/browser-runner.ts`, `tests/unit/anchor.test.ts`).

## Log

### 2026-12-29 - working tree
Built the team factory foundation: owner/admin/developer/viewer permissions, target registration, reports,
independent approvals, immutable plans, claimant leases, cancellation, audit events and patch-proposal review.
Validated 41 local unit/Convex mock integration tests and four browser/HTTP tests; the synthetic checkout
reproduces the duplicate-discount bug and passes the same actions on the fixed version. Lint, TypeScript
and the production build pass. Cloud connections are not claimed as verified; the CLI needs Convex sign-in.
No commits exist; the start time comes from product source-file metadata, weaker evidence than commit history.

Daytona is intentionally a generic devcontainer file only, not an active runtime integration or partner-usage claim.
The designed dashboard, shared evidence UI and automatic model-generated patch proposals are future slices.

Developer tooling validation: standardized package commands and skill examples on Bun, added writing-style rules, and corrected the local Convex shortcut to select a local deployment before starting development sync. Clarified the separate existing-cloud setup path in `docs/connections.md`; no backend sync, cloud provisioning, or authenticated connection verification was performed.
`bun run check` passed lint, TypeScript, and all 41 unit/Convex mock integration tests; `bun run build` passed, and all four browser/HTTP tests passed with installed Chrome using the Bun-based server command.

Planning and architecture documentation: added `TODO.md` with evidence-backed local completion items and separate pending live-service, UI, evidence, proposal, verification, and deployment milestones.
Required checklist updates after each verified implementation in `instructions.md` and `AGENTS.md`, and clarified that Mastra can run server-side in a future approved deployment (`docs/ARCHITECTURE.md`).
No application behavior or hosted service was changed.
Validation for this documentation update: `bun run check` passed lint, TypeScript, and all 41 unit/Convex mock integration tests; `bun run build` passed; checklist evidence paths passed a local existence check.
Browser tests were not rerun because no browser behavior changed.
