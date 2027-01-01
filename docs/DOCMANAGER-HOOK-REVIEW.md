# DocManager replay-hook review

The operator selected patch preparation only on 2027-01-01.
The inert [two-attribute patch](patches/docmanager-replay-hooks.patch) is ready for maintainer review, with a [candidate plan](patches/docmanager-replay-plan.json) that has not been requested or approved.
The patch has not been applied or deployed.
These source-only review copies preserve the proposal in Git; execution evidence and the original artifact copies remain ignored.

| File | Proposed attribute | Required behavior |
| --- | --- | --- |
| `app/page.tsx` | `data-testid="home-sign-in"` on the hero Sign In link | Exactly one visible matching link with `href="/login"` |
| `app/login/page.tsx` | `data-testid="login-heading"` on the existing heading | Exactly one visible matching heading containing `Welcome back` |

The patch changes no visible text, form handling, authentication or navigation destination.
Fresh downloads of these two public source files at commit `2a79f7dc59dfb113d84876f281f6bde591dacc77` passed `git apply --check --directory=artifacts/docmanager-preflight/hook-review-2a79f7d artifacts/docmanager-preflight/docmanager-replay-hooks.patch` on 2027-01-01.
The original artifact SHA-256 is `5d0f89c62497f20052263898fbbe22cbd32ac1a202fe874c3de601d6a36981d9`.
The committed review copy removes one empty context line without changing either attribute edit; its LF-normalized SHA-256 is `3bf6c08a251afc3d877eb0df66024a8e7f0fdd460f48c8087e311df6fd81ac4b`, and Git's patch parser confirms exactly one added and removed line in each target file.
This verifies compatibility with that pinned source, not the current repository head or a deployed target.
The ignored `artifacts/docmanager-preflight/hook-review.json` records sanitized review evidence.

Two fresh public HTML GETs returned HTTP 200 for `/` and `/login`, with neither proposed hook present on either page.
HTML availability does not establish successful client rendering or diagnose the recorded cloud-browser page failure.
The Bun 1.1.12 Windows browser launch failed before target navigation or test-account sign-in; independent current memberships, enabled target registration and the local production broker were not verified in this session.
No credentials, authenticated browser state, private session reference or recording URL was exported.

`bun run test:live:workflow-readiness` prepares a read-only check using the shared public-page inspector and separate normal sign-ins with the configured test accounts.
It blocks provider requests, application mutations and websocket mutations, reads current Convex memberships and targets, and uses only a GET to inspect broker availability without creating a pairing.
Its report contains only booleans, counts and fixed stages under ignored `artifacts/docmanager-preflight/workflow-readiness.json`; a browser-launch failure or an unsuitable existing membership leaves readiness blocked.
The checker does not create teams, grant access, register targets, save reports, request or approve plans, claim runs or enable execution.
Synthetic readiness tests do not establish live account or executor readiness.

The maintainer must separately review and authorize any target installation through the target project's normal process.
After installation, confirm rendering and exact hook behavior without weakening the runner's network policy, then verify two distinct suitably authorized identities in the same team and prepare the local production worker.
Only then review the exact stored report and immutable plan, obtain independent approval, and request fresh explicit approval for a bounded paid run.
Both historical direct-diagnostic allowances remain consumed, and line 196 remains incomplete.

Validation: focused ESLint and all three readiness-policy regressions passed, followed by all 13 synthetic Chrome page-readiness checks in `tests/browser/docmanager-readiness.spec.ts`.
The first `bun run check` passed lint and both TypeScript projects, then reported 1,037 passing tests and 12 artifact-fixture failures under the default Windows temporary path.
A repeat used workspace-local `TEMP`/`TMP` and the fixture's required `opencode` directory, without changing artifact guards, and passed lint, both TypeScript projects and 1,049 tests across the shared worktree.
That repeat still failed overall because one existing Entire Codex subprocess test exceeded its five-second timeout; no timeout or assertion was changed.
The subsequent focused run passed all 20 Entire tests and all three readiness-policy tests, without repeating the full check or changing its recorded failure.
The initial build compiled but stopped at a concurrently edited diagnostic-reload test's TypeScript error; a later invocation was blocked by another active Next.js build.
After that build released its lock, this session's final `bun run build` passed optimized compilation, TypeScript, all 18 generated pages and route finalization.
The overall `bun run check` remains unsuccessful, so this preparation does not claim the repository definition of done or close the paid acceptance item.
