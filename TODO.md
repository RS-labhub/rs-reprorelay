# R's ReproRelay: implementation checklist

This is the single source of truth for build progress, maintained according to `instructions.md`.
`[x]` means the stated scope is implemented and has validation evidence; `[ ]` means pending, partial, blocked, or not yet verified.
Local tests, mocked integrations, live-service checks, and deployment are separate milestones.
Tasks describe planned work, not permission to perform external side effects.

## Checklist maintenance

- [x] Create this evidence-based checklist, require updates after every verified implementation in `instructions.md` and `AGENTS.md`, and document Mastra's local-versus-hosted options in `docs/ARCHITECTURE.md`. Validation: `bun run check` passed lint, typecheck, and 41 tests; `bun run build` passed; checklist evidence paths were checked locally. No browser behavior changed.

## 1. Foundation: implemented locally

The initial validation evidence is recorded in `hackathon.md`: 41 unit/Convex mock integration tests, four local browser/HTTP tests, lint, typecheck, and production build passed.
These results do not verify hosted services or production readiness.

- [x] Initialize the Next.js and TypeScript foundation, project contract, product context, and architecture documentation. Evidence: `package.json`, `AGENTS.md`, `instructions.md`, `PRODUCT.md`, `docs/ARCHITECTURE.md`.
- [x] Implement Convex teams, database-backed membership roles, owner-only access changes, tenant isolation, and last-owner protection. Evidence: `convex/schema.ts`, `convex/teams.ts`, `convex/lib/auth.ts`, `tests/convex/factory.test.ts`.
- [x] Implement approved targets, bug reports, immutable run plans, independent approval, atomic claims, leases, cancellation, explicit expiry, and audit records. Evidence: `convex/targets.ts`, `convex/reports.ts`, `convex/runs.ts`, `tests/convex/factory.test.ts`.
- [x] Wire WorkOS auth routes, guarded workspace HTTP operations, and a Convex auth provider, without claiming live sign-in verification. Evidence: `src/proxy.ts`, `src/app/api/workspace/route.ts`, `src/components/convex-provider.tsx`, `tests/browser/foundation.spec.ts`.
- [x] Register and test a deterministic Mastra plan-validation workflow without model calls. Evidence: `src/mastra/index.ts`, `src/mastra/workflows/reproduction.ts`, `tests/unit/workflow.test.ts`.
- [x] Implement the bounded Anchor/CDP adapter and single-shot local worker with explicit execution opt-in, network guards, and cleanup paths. Evidence: `src/lib/integrations/anchor.ts`, `src/lib/integrations/network-policy.ts`, `src/lib/factory/browser-runner.ts`, `scripts/factory-once.ts`, `tests/unit/anchor.test.ts`; vendor lifecycle checks are mocked.
- [x] Implement inert patch-proposal storage and independent accept/reject review, with no automatic application. Evidence: `convex/proposals.ts`, `tests/convex/factory.test.ts`.
- [x] Demonstrate the duplicate-discount bug and fixed behavior with the same actions against a synthetic local fixture. Evidence: `scripts/fixture-server.mjs`, `tests/browser/reproduction.spec.ts`; this is not a real Anchor run.
- [x] Document connection setup and presence-only diagnostics. Evidence: `docs/CONNECTIONS.md`, `scripts/check-connections.ts`; configured does not mean connected.
- [x] Configure Entire's local OpenCode integration with automatic checkpoint uploads disabled. Evidence: `.entire/settings.json`, `.opencode/plugin/entire.ts`, earlier `entire status`; checkpoint verification remains separate below.
- [x] Add a portable devcontainer without provisioning a Daytona runtime. Evidence: `.devcontainer/devcontainer.json`.

## 2. Account setup and live integration verification

- [ ] Finish WorkOS development configuration and verify sign-in, callback, session refresh, and sign-out with real execution evidence. Next action: follow `docs/CONNECTIONS.md`, keeping secrets private.
- [ ] Authenticate the Convex CLI for the intended existing project, confirm the deployment selection, and regenerate analyzed bindings. Blocker: earlier codegen returned `401 MissingAccessToken`; backend sync requires operator approval.
- [ ] Configure the matching WorkOS client ID in the selected Convex backend and verify authenticated team access against that backend.
- [ ] Verify two real identities can collaborate with the intended roles, cross-team denial, and independent run approval, without a self-approval shortcut.
- [ ] Implement a secure, short-lived worker credential handoff and expiration handling so the operator does not need to guess or invent a `REPRORELAY_WORKER_TOKEN`. Current worker expects a WorkOS access token; no token-export endpoint is authorized.
- [ ] Show the real team ID to authorized users and document how it supplies `REPRORELAY_TEAM_ID` for local execution.
- [ ] Verify Entire checkpoint creation after an explicitly authorized first commit; do not upload transcripts.

## 3. Designed team workspace

- [x] Clarify workspace overview and permissions in `src/components/workspace/workspace-screen.tsx`. Show role-specific guidance and separate reporting, execution, approval and target permissions. Local validation on 2026-12-31: `bun run check` (616 tests), `bun run build` and 26 Chrome tests in `tests/browser/workspace.spec.ts` passed, including all four roles and reactive demotion.
- [x] Clarify approval queue access, review restrictions, the 50-run limit and reload guidance in `src/components/workspace/approval-queue.tsx`. Replaced the operator reminder assertion in `tests/browser/approval-queue.spec.ts` with recovery and safe reload checks. Local validation on 2026-12-31: `bun run check` (614 tests), `bun run build` and 18 Chrome browser tests across approval-queue and connected-queue passed.

- [ ] Have the user select an Impeccable visual direction and record the approved system in `DESIGN.md` before implementing designed screens.
- [ ] Mount the authenticated Convex provider and build the signed-in shell with real team creation/switching, loading states, and honest empty/error states.
- [ ] Build owner-only access settings and role-aware controls, while keeping authorization enforced by Convex.
- [ ] Build admin/owner target registration and enable/disable controls with explicit authorization-to-test attestation.
- [ ] Build bug-report intake and bounded plan editing with validation and a reviewable immutable-plan preview.
- [ ] Add tenant-scoped queue/report queries where needed and build the approval queue with independent approval and allowed cancellation actions.
- [ ] Build run detail and audit timeline views that distinguish assertion failures from infrastructure failures.
- [ ] Validate keyboard navigation, accessible forms/status updates, narrow-screen layouts, and loading/denied/failure paths with browser tests.

## 4. Live reproduction and private evidence

- [ ] Approve an owned or authorized public HTTPS demo target; do not create a tunnel or deploy a target without separate approval.
- [ ] Add per-team run quotas, concurrency/spend limits, and approval freshness controls before unattended execution.
- [ ] Add infrastructure-level egress and DNS-rebinding protections before claiming hostile-target or production safety.
- [ ] Run one independently approved Anchor reproduction only after explicit paid-execution approval, and record real assertions and session-cleanup evidence.
- [ ] Add member-only artifact upload/download with tenant-isolation and denied-access tests; never use public screenshot links.
- [ ] Add artifact review/redaction and explicit sharing controls before any screenshot sharing.
- [ ] Add artifact retention/deletion and orphan-session reconciliation with bounded recovery; never blindly retry browser actions after an expired lease.
- [ ] Build the evidence viewer using protected real artifacts, with clearly labeled synthetic fixtures if used.

## 5. Mastra orchestration and proposal workbench

- [ ] Define the next bounded Mastra workflow steps and their input/output contracts, keeping Convex authoritative for permissions, approvals, claims, and run state.
- [ ] Select an explicit model/provider only when model-backed planning or proposals are wanted, and define budgets and untrusted-input handling before model calls.
- [ ] Add an isolated read-only repository snapshot tied to a base commit, with approved data-access scope and no code execution/application.
- [ ] Generate validated inert patch proposals tied to a report, completed evidence run, and exact base commit, with path/size constraints and failure tests.
- [ ] Build the proposal diff/review UI with independent accept/reject actions and an explicit distinction between accepted and applied.
- [ ] Configure durable Mastra workflow storage if workflows must resume across restarts or multiple instances; runtime snapshots must not become an alternate authority for Convex approvals.

## 6. Verification loop

- [ ] Implement an explicit verification-run relationship that reuses the approved assertions against an explicitly approved fixed target, with a new independent approval.
- [ ] Compare original and verification outcomes side by side and mark verified only from successful recorded assertions, not model opinion.
- [ ] Demonstrate the full report, approval, reproduction, evidence, proposal review, and verification flow with real integration evidence, not only the synthetic fixture.

## 7. Optional approved deployment and submission

Deployment is not authorized by this checklist, and the local-first path must remain usable.

- [ ] Choose hosting and an operating model: hosted Next.js with a local operator worker, or hosted Next.js with a separately approved hosted Mastra/worker service.
- [ ] Integrate short Mastra workflows into authenticated server-side application routes or a secured service as appropriate; keep long browser execution out of short-lived request handlers.
- [ ] Before hosted execution, define short-lived worker identity, team authorization, secret storage, protected artifact storage, timeouts, cleanup, and spending controls; do not deploy a personal access token as a permanent service credential.
- [ ] Deploy only after explicit approval, then verify WorkOS production configuration, Convex authorization, protected workflow access, and actual hosted behavior.
- [ ] Review ignored/private files, then create the first commit, remote, and push only when explicitly authorized.
- [ ] Prepare a concise demo and refresh `hackathon.md` with verified URLs and partner evidence, without private data or invented claims.
- [ ] Have the owner review the current submission requirements and manually submit when ready; never auto-submit.
