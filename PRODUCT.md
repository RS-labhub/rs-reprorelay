# R's ReproRelay

<!-- impeccable:product-schema 1 -->

## Platform
web

## Stack
Confirmed: Next.js + TypeScript, Convex database, WorkOS authentication, Anchor browser execution,
Entire development tooling for OpenCode and Codex, Mastra orchestration. Local development with a devcontainer only for Daytona portability.

## Users
Developers are the primary audience, submitting and replaying bugs in small software teams; owners manage access, admins approve test targets, and viewers inspect reports.
Developer-first priority was confirmed by the builder during workspace direction selection.

## Product Purpose
R's ReproRelay helps software teams turn a bug report into a repeatable browser test.
A developer writes the steps and expected results, a second teammate approves the plan, and the team reviews the recorded outcomes before deciding what to fix.
Evolve into a software factory with patch proposals, never silent auto-merges or deployments.
The intended factory automatically dispatches independently approved plans, executes bounded browser work and records results within explicit execution and spending limits.
Factory includes a locally implemented bounded dispatcher: an operator starts and pairs an explicit session allowance, then independently approved plans can be claimed automatically while that access remains valid.
Worker heartbeats, recorded execution stages and durable outcomes are locally implemented; backend installation and real paid stored-workflow acceptance remain separate milestones.

## Product Story and Examples
The product story covers reporting, independent approval, and reviewing test outcomes to assess fixes with equal clarity.
This is a general software testing workflow, not a checkout or pricing application.
Use representative UI bugs, such as a navigation panel failing to open, rather than centering the interface on checkout totals.
The landing walkthrough advances only when the visitor explicitly chooses a stage or next action.
The user requested moving ASCII as background decoration on 2026-12-31, including varied patterns across sections.
ASCII is background decoration, not the primary product illustration or content.
Keep the auth pages' Hanken Grotesk typography, font sizes, neutral colors, grain texture and controls consistent across the application.
Walkthrough stages still advance explicitly, with reduced-motion alternatives and a pause control for continuous background animation.
Recorded assertion results indicate whether an expectation matched; they do not include captured page text.

## Operating Context
Intake → deterministic reproduction plan → human approval → bounded browser execution → evidence review → patch proposal → approved verification run. Local operators run the worker; Convex holds shared team state.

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
Customer-facing copy should describe the user's task in concise language and keep implementation providers out of ordinary SaaS flows; verification codes should use a segmented OTP field.
The session verification dialog uses the builder-selected centered layout: one short message, six square code boxes, a full-width Verify button and a plain Cancel link.
The builder pinned the Evidence Workspace system in `DESIGN.md`, then corrected the shell to use neutral gray/charcoal navigation, black light-mode and white dark-mode primary buttons, a compact team selector restored above navigation with a matching-width popup, a monochrome app mark, and full names with ellipsis and the selected team's role inline.
Dark mode follows the user's Appwrite screenshot reference for near-black neutral surfaces, subtle separators, and muted gray text while retaining white primary actions; both Workspaces and an explicit back control return to the team list.
Keep Hanken Grotesk, Commit Mono for technical values, structured rows, and no decorative console or factory styling; the saffron experiment was explicitly rejected.

## Evidence on Hand
Real Anchor diagnostics include a preserved recording with verified local playback, while the latest website assertion failed.
No public deployment, real user metrics, testimonials or completed independently approved stored-workflow run is verified.
Local synthetic fixture and test artifacts must be labeled as such.

## Product Principles
1. Evidence before confidence.
2. Human review before side effects.
3. Team isolation is a backend invariant.
4. Proposals are not applied changes.

## Open Decisions
The Evidence Workspace visual direction is approved; implemented and verified surface scope is tracked separately in `TODO.md`.
Model provider and automatic patch generation are not configured in this foundation.
