# R's ReproRelay

<!-- impeccable:product-schema 1 -->

## Platform
web

## Stack
Confirmed: Next.js + TypeScript, Convex database, WorkOS authentication, Anchor browser execution,
Entire/OpenCode development capture, Mastra orchestration. Local development; a devcontainer only for Daytona portability.

## Users
Small software teams: owners manage access; admins approve test targets; developers submit and replay bugs;
viewers inspect reports. Confirmed by the builder during foundation initialization.

## Product Purpose
Turn a reported UI bug into a reviewable reproduction plan, a controlled browser replay, and evidence a teammate can verify.
Evolve into a software factory with patch proposals, never silent auto-merges or deployments.

## Operating Context
Intake → deterministic reproduction plan → human approval → bounded browser execution → evidence review →
patch proposal → approved verification run. Local operators run the worker; Convex holds shared team state.

## Capabilities and Constraints
- Multi-tenant teams with owner, admin, developer, viewer roles enforced in Convex.
- Register only applications the team owns or is authorized to test.
- Approval before browser execution; read-only evidence access scoped to team membership.
- Future patch proposals remain inert until explicitly reviewed; no automatic application, commit, merge, or deployment.
- No production financial operations or real customer credentials in demonstration runs.
- Cloud browsers cannot reach localhost without an explicitly approved tunnel; default local tests use local Chromium.

## Brand Commitments
Exact product name: R's ReproRelay. Professional, direct language. Impeccable is the only design skill.
Brand lockup: when the R icon is next to the product name, the visible text is only `'s ReproRelay`, matching the auth pages; retain the full name for assistive technology, and use `R's ReproRelay` when no icon accompanies it.

## Evidence on Hand
New project initialized for Build Break. No public deployment, real user metrics, testimonials, or completed cloud runs.
Local synthetic fixture and test artifacts must be labeled as such.

## Product Principles
1. Evidence before confidence.
2. Human review before side effects.
3. Team isolation is a backend invariant.
4. Proposals are not applied changes.

## Open Decisions
Visual direction will be selected with Impeccable before the first designed application surface.
Model provider and automatic patch generation are not configured in this foundation.
