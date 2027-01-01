# Recorder live acceptance: TODO line 201

## Reviewed scope

The operator selected `https://docmanager.rohansrma.me` and `https://github.com/RS-labhub/rs-docmanager` for recorder acceptance on 2027-01-01.
This task concerns reporter clicks, consent, revocation and interruption, with normal sign-in to R's ReproRelay through the two existing environment-configured accounts.
It does not establish reporter-step sharing, video playback or an approved browser replay.
Backend installation, target publication and isolated real application mutations still require the specific approval below.

## Verified preparation

The read-only `bun tests/live/capture-preflight.ts` check confirmed local app health, matching frontend/development backend selection and 55 installed functions.
All five original capture functions were absent: public `captures.context`, `captures.configureTarget`, `captures.save`, `captures.remove` and internal `captures.expire`.
All four dedicated account variable names were present; no values, identities or sessions were printed, and the preflight performed no sign-in or application write.
The initial sandbox could not reach loopback; the scoped read-only invocation with loopback access completed successfully and reported the missing installation as blocked.
This function inventory checks names, kinds and visibility, not full argument/schema compatibility or live authorization behavior.

All 107 original focused capture contracts passed across Convex authorization, the portable data boundary, protocol and connection suites.
All 30 recorder browser tests passed in installed Microsoft Edge against synthetic intercepted target pages, including consent, pause/resume, exclusions, role/connection/target revocation, closure/navigation interruption, review, deletion, ambiguous saves and light/dark responsive layouts.
The Edge run used a separate loopback fixture on port 3193 and no real accounts or external target navigation.
The first browser launcher failed because its ignored configuration used the wrong fixture working directory; correcting that directory allowed the complete successful run.
These results establish synthetic Edge coverage, not real target installation or real account acceptance.

## Inert DocManager installation proposal

Public source review used revision `2a79f7dc59dfb113d84876f281f6bde591dacc77` and read only the manifest, root layout, Next configuration and request proxy.
The existing proxy permits `/public/` paths, while a direct check of the uninstalled root recorder URL returned HTTP 307; no redirect destination or private data was retained.
The proposed patch therefore adds exactly two files under DocManager's source `public/public/` directory, served at `/public/` URLs, without changing the existing proxy, layout, authentication or headers.

| Proposed source file | Purpose |
| --- | --- |
| `public/public/reprorelay-capture-test.html` | Public, noindex synthetic page with a disclosure toggle, nonsensitive click hooks, a private input and an excluded region. |
| `public/public/reprorelay-recorder-v1.js` | Exact generated recorder bundle, served from the target's own HTTPS origin. |

The proposed test URL is `https://docmanager.rohansrma.me/public/reprorelay-capture-test.html`.
The script uses `data-workspace-origin="http://localhost:3000"`, binding its handshake to the existing local R's ReproRelay app; its `src` is `/public/reprorelay-recorder-v1.js`, so the HTTPS target loads no HTTP script.
The target tab contains only public synthetic material and no target sign-in or data submission.
The page has no application interaction script beyond the recorder and uses native disclosure behavior to avoid replacing the product UI or depending on DocManager hydration.
The existing root layout and Supabase application code do not execute for this static test document.
No CSP, opener isolation or authentication restriction is weakened; actual response policy and handshake behavior must still be checked after publication.

Review artifacts remain ignored under `artifacts/docmanager-capture-installation/`: `docmanager-capture.patch`, `installation-review.json`, source snapshots and the two proposed files.
The patch passed `git apply --check` against an isolated empty applicability directory; it has not been applied to DocManager, built there or published.
The recorder bundle SHA-256 is `1a0c69a395273d507204463d769cafd931b8a23ef2db8fdd622360dc9a367d79`.

## Backend candidate and installation review

Concurrent changes to capture history, execution availability and diagnostics appeared in the shared workspace during validation.
The proposed original capture installation is therefore frozen separately under `artifacts/capture-201-backend/` from repository revision `e4a307e31201cc8e69f7a3a035c7ae557bc64180`.
The 39 Convex/domain TypeScript files have aggregate SHA-256 `8af2f36d130b5b5973100b38b4c532cbe2736f3f51ceb121f323361f3f2d440b`; `review.json` records that source and no environment file was copied.
This is the committed baseline with the original five capture operations, capture table/indexes, target opt-in and empty-team capture blocker, not the concurrent history/sharing extension.
A Convex sync installs the entire candidate backend, so approval must cover its full source and comparison with installed contracts; a five-function absence check alone cannot prove that every existing function body is unchanged.
Preserve all 55 existing installed function identifiers and compare their argument/return contracts before any sync; stop if the candidate removes or changes an unrelated installed contract.
The preparation comparison passed: all 55 installed function kinds, visibility and argument/return contracts are preserved, and the candidate adds exactly the five original capture functions for 60 total; application handlers were not invoked, and function bodies were not compared with the running backend.
The isolated frozen backend also passed `bunx --no-install tsc --noEmit --project convex/tsconfig.json` using the existing installed dependencies.
Do not sync the mutable root workspace or add the concurrent history/execution/diagnostic changes to this approval.
Use one bounded development sync with strict typechecking and analyzed bindings, no watcher, backend reselection, environment rewrite, production deployment or automatic retry.
Afterward, recheck the matching backend, original capture contracts, anonymous denial and preservation of existing contracts before starting real acceptance.

## Approval scope and live procedure

Approval must identify the reviewed backend candidate, authorize publishing the two-file DocManager proposal, and allow only the isolated application records and changes needed below.
No target publication or backend installation has been performed during preparation.

1. Sign in once per existing test account through the normal R's ReproRelay email/password form in separate browser contexts, keeping credentials and ordinary authentication in memory and disabling screenshots, traces, videos and storage exports.
2. Confirm distinct authenticated identities and current Convex memberships without printing personal values; use a specifically approved isolated shared test team, target and saved report, or obtain approval for the exact missing records and role setup before creating them.
3. Verify DocManager's published test document and recorder asset return HTTP 200 without redirects, have the expected content types and bundle digest, retain existing security policy, and expose the expected nonsensitive hooks.
4. Register the exact authorized target origin only if needed, then have a current admin/owner explicitly attest to the actual installation and enable target capture.
5. Open the saved report's recorder; verify that workspace consent starts unchecked and opening either page alone records nothing, then launch the approved path and require separate initially unchecked target consent.
6. Record the harmless toggle, pause and click without collection, resume explicitly, and verify only supported click selectors appear; private input and excluded-region actions must never appear.
7. Stop, remove an unwanted selector, manually add the expectation `Synthetic panel is open.`, review the exact plan and save one explicitly approved quarantined attachment; verify the private receipt after reload and fixed seven-day deadline without claiming full content-history delivery.
8. Start a new disposable capture in one account and disable target capture from the other current admin/owner; verify reactive disposal, ended target observation and denial of a fresh save while disabled, without an automatic retry or membership change.
9. If membership-removal acceptance is required, separately approve the exact isolated member removal and possible restoration; existing test credentials do not authorize changing another member's access.
10. Re-enable only if approved, then independently test target-tab closure, full-document navigation, target-side discard and local connection loss; each must clear unsaved steps and stop observation, with no automatic recovery or save.
11. Delete only the newly saved test attachment after explicit consequence review if cleanup is approved, confirm its tombstone receipt and retained report, and leave target capture disabled at handoff if that final state was approved.
12. Record each stage as passed, failed or not run using sanitized check names and counts; stop on uncertain mutations, MFA/verification, provider restrictions or unexpected target origin/policy rather than replaying work.

Consent, target opt-out and connection interruption can be verified without removing another person's membership.
Membership revocation, private sharing and media access remain separate outcomes unless their exact setup and operations are approved and executed.
No worker, Anchor session, paid browser call, stored-run request/approval/execution, commit or push is needed for this recorder acceptance.

## Validation limits

The changed preflight and browser configuration passed focused ESLint and strict standalone TypeScript validation.
Repository-wide `bun run check` passed lint but stopped on concurrent unfinished diagnostic-reload TypeScript contracts.
`bun run build` compiled the application but stopped during typechecking on concurrent unfinished capture-history, execution-availability, diagnostic and worker contracts.
Those changes belong to other ongoing work and were preserved; neither command completed successfully for the shared workspace, and the original line-201 acceptance remains unchecked.
