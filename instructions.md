# Engineering instructions

## Stack and scope
Next.js App Router + strict TypeScript, Convex DB/functions, WorkOS AuthKit, Anchor CDP + Playwright, Mastra deterministic planning workflow, Entire for development provenance.
Develop locally first; Mastra can also run server-side in a future approved deployment, as described in `docs/ARCHITECTURE.md`.
Daytona is a portable `.devcontainer/devcontainer.json` only, not a runtime dependency.

## Required implementation checklist
- `TODO.md` is the single source of truth for implementation progress; `docs/ROADMAP.md` describes the phases and `hackathon.md` records public evidence.
- Before implementing, read `TODO.md`, select the smallest authorized unchecked item, and define its acceptance criteria.
- After every successful implementation, update the matching item to `[x]` in the same work session, before handoff, and record the relevant file paths and validation evidence.
- Completion requires the definition of done below: run `bun run check` and `bun run build`, plus browser tests for browser changes, and record actual outcomes rather than assumed success.
- Keep incomplete, partially implemented, blocked, or unverified items as `[ ]`; add a short progress or blocker note and the next action instead of checking them off.
- Separate local/mock implementation from real integration verification and deployment; passing mocks does not complete a live-service item.
- If later work invalidates a completed item, reopen it and explain the remaining work; add newly discovered tasks under the relevant phase without discarding existing progress.
- Update `hackathon.md` when there is new evidence, without secrets, personal data, or claims of unperformed execution.
- The checklist does not authorize paid calls, account changes, provisioning, commits, pushes, deployments, or submission; obtain the required explicit approval separately.

## Delivery phases
1. **Foundation (this slice):** repository, skills, typed contracts, RBAC, teams, reports, approved run lifecycle, local worker, adapter, tests, connection diagnostics.
2. **Operate UI:** use Impeccable's new-work direction picker; team switcher, intake, queue, evidence review, access settings. Never label mock data as live.
3. **Evidence:** review/redact screenshots before sharing; signed/member-only delivery; lease recovery and artifact retention jobs.
4. **Patch proposals:** generate a structured suggestion tied to report/run/evidence/commit; reviewers accept or reject. No code execution/application until an isolated workspace and separate approval policy exist.
5. **Verify:** rerun the same approved plan against an explicitly approved fixed target, compare assertions, then mark verified by evidence rather than model opinion.

## Conventions
- `src/lib/domain`: portable validators and state/permission rules. No React or vendor clients.
- `convex`: persistent authorization, atomic transitions, tenant-scoped indexes; internal helpers are not public functions.
- `src/lib/integrations`: server/CLI-only clients. Never import these into client components.
- `src/mastra`: deterministic orchestration; model selection is explicit and opt-in later.
- `scripts`: local operator entry points, no resident worker auto-start at app boot.
- `tests`: pure, Convex integration, and local browser tests; paid vendor calls are mocked.
- Follow `AGENTS.md`'s Authenticated test accounts section for test-account selection, isolated sessions and credential handling.
- Prefer explicit return types at security boundaries. Validate all external payloads with Zod or Convex validators.
- Use Bun for package management and package scripts, and use `bunx` for package executables. Commit the lockfile when the owner is ready. Do not mix package managers.
- Follow the writing style in `AGENTS.md`: no em dashes and no manual line breaks within prose sentences.
- Keep errors actionable but sanitize provider errors. No tokens, prompts with secrets, or CDP URLs in logs.
- Use `src/components/ui/dropdown.tsx` for value-selection dropdowns throughout the application; do not introduce ad hoc native selects or duplicate selection menus. Keep action menus semantically distinct from value selection.
- Remove confirmed disposable drafts and one-off scripts after their work is replaced and validated; keep reusable test fixtures, regression tests, required licenses, and useful project documentation. Investigate unfamiliar files and preserve user work before deleting anything.

## Definition of done
Tests cover success and denied cases; lint/typecheck/test/build pass; environment needs are documented; connection states are accurate; API keys never enter `NEXT_PUBLIC_*`; external side effects require operator opt-in.
Update the corresponding `TODO.md` items and their evidence before reporting implementation complete.
Read `docs/CONNECTIONS.md` for setup and remaining account actions.
