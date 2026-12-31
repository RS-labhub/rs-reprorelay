# Development rename installation and real acceptance

Status: full development installation verified on 2026-12-31, followed by operator-confirmed rename success in the existing signed-in browser; the separate automated sign-in/reload command was not run.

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
After approval and installation, it opens a visible ephemeral Chrome context at `http://localhost:3000/app` and waits up to five minutes for the operator to sign in normally.
It creates one isolated development team, renames it once through the pencil editor, reloads the real page and checks the persisted name, unchanged team ID, owner role and absence of application/Convex console errors.
It exports no credentials or storage state and records no screenshots, traces, request bodies or real record IDs.
On failure it reports only the stage, stops without mutation replay or automatic cleanup and leaves any created team retained for inspection.
On success the isolated test team is also retained; no deletion is approved implicitly.
This owner flow does not establish real two-user denial, which remains a separate acceptance check.

The installation is complete, and the operator retried the rename in the same signed-in session and reported that it worked.
That is operator-observed live rename evidence, not independently captured automation, a confirmed reload observation or real two-user denial.
The optional isolated-team live command remains unexecuted because the operator chose the existing browser instead.
Post-sync `bun run check` passed lint, both TypeScript projects and all 721 tests, and `bun run build` passed.
