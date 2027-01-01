# Development rename installation and real acceptance

Status: full development installation verified on 2026-12-31, followed by operator-confirmed rename success; the automated owner sign-in, isolated-team rename and persistence-after-reload acceptance passed on 2027-01-01 at 06:01 UTC.

## Observed failure

The operator's attempted rename failed because the selected development backend does not export `teams.rename`.
A fresh read-only function-spec check on 2026-12-31 confirmed that the selected development backend matches the frontend configuration, has 52 functions and lacks that mutation.
The same metadata shows that `runs.history` does not yet accept `needs_attention`.
The preceding 124 Chrome checks used synthetic fixture data, and the eight rename Convex tests used an in-memory database; neither established running-app acceptance.

## Frozen installation candidate

The inert source archive is `artifacts/rename-dev-sync-review/backend-source.zip`, with per-file SHA-256 values in `manifest.json` and validator comparisons in `api-changes.json` in that directory.
It contains the current backend, generated bindings, portable domain dependencies and package/compiler configuration, without environment files, credentials, account records or session files.
Its declared public surface has 53 functions: `teams.rename` is the only addition and no existing function is removed.

| Reviewed API change | Behavior included in a full development sync |
| --- | --- |
| Add `teams.rename` | Current database owner authorization, expected-name comparison, 1 to 80 character name, unchanged team identity/access and atomic audit. |
| Extend `runs.history` arguments | Allow the previously requested bounded Needs attention filter. |
| Extend `invitations.inspect` result | Include the separately pending already-member invitation recovery result. |

Convex installs the full backend source, so approval must cover this candidate rather than imply that the CLI installs only one function.
These API comparisons do not prove that every installed module implementation is identical to local source.
The attempted read-only active-schema check did not complete; there is no fresh claim that schema or index definitions match.
Review that remaining preflight before installation, and stop on unexpected schema changes, function removal, deployment drift, source drift or a provider restriction.

## Proposed execution after explicit approval

The operator subsequently approved syncing the whole current Convex backend, and the bounded installation below completed once with Node 22.22.0.
Post-sync metadata confirmed the app-matched backend has 53 functions, only `teams.rename` was added, no function was removed, and the history argument and invitation recovery result match the candidate.
Both environment files remained unchanged and the public anonymous membership query was denied without an identity override or admin application client.
The earlier read-only active-schema attempt remains an unsuccessful preflight observation, not a separate claim of schema parity; the subsequent approved full source was accepted by the standard Convex sync.

Use the existing selected development backend and a supported Node runtime as documented in `connections.md`.
Verify the frozen source hashes, keep the frontend's current backend selection and environment files unchanged, then perform one bounded `bunx convex dev --once --typecheck enable --tail-logs disable` installation without a watcher or `--run` action.
Compare function metadata afterward with the reviewed candidate, including `teams.rename`, the history filter and the invitation result; readiness output alone is not real rename acceptance.
No production deployment, provisioning, worker, Anchor session, model, paid browser, commit or automatic retry is included.

## Real signed-in acceptance

`bun run test:live:rename` is a separate opt-in command that refuses to launch without `REPRORELAY_LIVE_RENAME_APPROVED=true`.
The guard was executed without approval and stopped before opening a browser or making an application request.
After approval and installation, it opens a visible ephemeral Chrome context at `http://localhost:3000/sign-in` and signs in through the normal application form using `WORKOS_WORKER_ACCOUNT1_EMAIL` and `WORKOS_WORKER_ACCOUNT1_PASSWORD`, loaded privately from the process environment or ignored environment files.
It submits authentication once and stops on failed sign-in, incomplete credential configuration or additional verification without replaying authentication or bypassing a challenge.
When neither credential variable is configured, it instead waits up to five minutes for normal interactive sign-in.
It creates one isolated development team, renames it once through the pencil editor, reloads the real page and checks the persisted name, unchanged team ID, owner role and absence of application/Convex console errors.
It exports no credentials or storage state and records no screenshots, traces, request bodies or real record IDs.
On failure it reports only the stage, stops without mutation replay or automatic cleanup and leaves any created team retained for inspection.
On success the isolated test team is also retained; no deletion is approved implicitly.
This owner flow does not establish real two-user denial, which remains a separate acceptance check.

The installation is complete, and the operator retried the rename in the same signed-in session and reported that it worked.
That is operator-observed live rename evidence, not independently captured automation, a confirmed reload observation or real two-user denial.
The optional isolated-team live command was subsequently attempted on 2027-01-01 under the operator's request to finish its checklist item.
The first restricted-process attempt stopped while opening Chrome; the same command then opened installed Chrome outside that sandbox and reached the normal interactive sign-in wait.
Its five-minute wait ended at `wait for real signed-in workspace`, before any team creation or rename, so persistence after reload remains unverified and no mutation was retried.
After reopening Chrome at the operator's request, interactive acceptance still did not reach a signed-in workspace.
The updated harness then submitted the configured account's normal sign-in form once and stopped at `normal test-account sign-in did not complete`, before any test team creation or rename.
No authentication retry followed that failure; resolve the configured account's normal sign-in before rerunning the acceptance command.
All eight focused rename contracts, final `bun run check` (lint, both TypeScript projects and all 721 tests) and `bun run build` passed, and the no-approval guard still refused execution.
The successful check used process-scoped workspace temporary directories after the default-directory run failed 12 worker-artifact setup cases.
Post-sync `bun run check` passed lint, both TypeScript projects and all 721 tests, and `bun run build` passed.

## Automated owner acceptance completed, 2027-01-01

At the operator's renewed request, the configured test account signed in normally and the live command returned a passing result at 06:01 UTC.
The test created one isolated development team, renamed it once through the inline pencil editor, reloaded the real page and confirmed the saved name, unchanged team ID and owner role, with zero page errors and zero Convex console errors.
The team remains retained and no access change, deletion, worker, paid browser run or backend installation occurred.
The first invocation in this follow-up stopped before a sign-in submission; the harness was then corrected to open `/sign-in` directly with bounded navigation and browser launch, plus sanitized stage and operation counters.
The successful invocation submitted sign-in once and did not retry the create or rename mutations.
The no-approval guard was separately rechecked and returned exit code 2 before browser launch.
This execution supersedes the earlier sign-in blocker for the owner rename/reload command; real nonowner rename denial needs separate execution evidence, and history-filter acceptance is tracked independently.
Final `bun run check` passed lint, both TypeScript projects and all 739 tests across 50 files, and `bun run build` passed.
