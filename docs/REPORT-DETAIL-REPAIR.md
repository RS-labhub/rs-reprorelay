# Report detail repair, 2027-01-02

The report page now leads with the bug title and description, compact target/origin/date metadata and a disclosed complete report identifier.
Section links expose manual plan entry, saved sessions and run requests; manual steps precede saved session history, and optional replay-video consent follows ordered actions.
Run request rows group their status, requested date and Open run action, with the saved plan in a native disclosure.
Back to reports was removed at the user's request; the existing Reports navigation returns to the list and unsaved report forms retain Discard draft.
The approved neutral Evidence Workspace direction, shared controls, privacy requirements and independent approval rules remain intact.

## Current development installation

The operator explicitly approved the full reviewed development rollout, including report management, 45 additional named functions, current schema/HTTP/existing-function changes and the two screenshot-cleanup schedules.
The corrected one-shot sync completed on 2027-01-02 at 09:08 UTC with strict typechecking and analyzed code generation, leaving environment files unchanged.
An initial upload was rejected before installation because Convex forbids hyphens in module paths; `convex/lib/evidenceStorage.ts` and `convex/lib/runRecovery.ts` now use valid paths with updated imports.
Read-only metadata at 10:16 UTC confirmed the frontend-matched development backend exposes all 100 source-defined functions and three HTTP routes, including all seven public capture functions, both public report-management mutations and public `dispatch:overview`, with no missing or unexpected named functions.
Post-sync `bun run check` passed lint, both TypeScript projects and all 1,400 tests across 87 files; `bun run build` passed all 22 application routes.
This resolves installation of the missing `captures:context`; authenticated capture/CRUD, real artifact storage and actual scheduled cleanup effects remain unverified.
No real report edit/deletion, worker start, paid browser, frontend deployment or commit occurred.
See `CLOUD-DEVELOPMENT.md` for the central receipt and verification record.

## Capture error

`convex/captures.ts` already exports the public `context` query with authenticated membership, permission and related-record checks.
The capture connector previously used the throwing `useQuery` hook, causing a missing-function response to enter React's error path and latch its boundary until remount.
It now uses the installed Convex client's object-form reactive hook with `throwOnError: false`, checks explicit pending/error/success state, and renders a sanitized recovery message with Back to report.
Errors and disconnection unmount capture state; loading removes the active task and consent, and a recovered subscription starts fresh.
Team/report changes also reset the unexpected-error boundary.
No role bypass, fake capture context or application-level mutation retry was added.

## Execution evidence

- Final `bun run check` passed lint, both TypeScript projects and 1,382 unit/Convex tests across 86 files.
- Final `bun run build` passed and generated all 22 application routes.
- All 81 selected synthetic Chrome report, capture, capture-history and connector checks passed before removal of Back to reports.
- All 19 final report/connector checks passed after removal, including normal Reports navigation and pending-save/plan locks.
- Both-theme 1440/1024/390/320px checks passed keyboard, overflow, literal-content and empty/denied/pending behavior; final desktop/mobile report captures were reviewed locally.
- The connector fixture uses the shipped connector and real Convex React hooks with an in-memory synthetic transport, including a missing-function response, access denial, loading, recovery and disconnection; it opens no real backend or target and performs zero writes.

Synthetic visual evidence is retained under ignored `.impeccable/review/reports/`, `artifacts/capture-ui/` and `artifacts/session-history/`.
Impeccable's changed-file scan reported existing shared-stylesheet advisories and the intentional 24px report title, now documented as `record-title` in `DESIGN.md`.
The local UI review disposition is ship; this is not authenticated capture or backend installation acceptance.

## Historical pre-installation diagnosis

The following records the diagnosis and approval boundary before the successful installation above; its pending-installation statements describe that earlier state.

A read-only metadata check confirmed the configured development backend matches the app, exposes 55 functions, and lacks `captures:context`, `captures:configureTarget`, `captures:save`, `captures:remove`, `captures:history`, `captures:read` and `captures:reviewAndShare`.
No backend URL, credentials, database records or raw provider payload was printed.
The check performed no backend sync or application mutation.
The user's subsequent Try now request repeated this read-only check and returned the same result: 55 installed functions and all seven public capture functions absent.
The graceful recovery fixes the runtime failure; recording and session history remain unavailable until their backend contracts are installed.

The project contract requires explicit backend installation approval, and earlier one-time sync approvals do not authorize this rollout.
Do not run a full checkout sync as though it installs only capture: the current source also includes new worker, spending, video, artifact and retention contracts, including two 15-minute screenshot cleanup crons that can physically delete eligible stored files after installation.
The next installation slice must identify the exact intended schema/functions/indexes/jobs, review compatibility and overdue retention effects, and receive approval for that concrete rollout before syncing.
After an approved installation, confirm each required public function and schema/index contract, then perform separately scoped authenticated capture tests with the existing dedicated test accounts and an authorized instrumented target.
No backend sync, account/storage change, target installation, worker execution, paid call, commit or deployment occurred in this repair.

## Historical full-checkout rollout inventory

The read-only source/metadata comparison found 98 source-defined query/mutation/action exports, 55 installed functions and 43 additional function identifiers, with no installed identifiers absent from the source.
This is a function-name inventory, not a comparison of deployed function bodies or database schema.
This inventory and fingerprint describe the earlier capture-repair snapshot; the subsequent report-management implementation adds `reports.update`, `reports.remove`, a changed `reports.get` response and optional report revision, so a future rollout must include those changes and obtain a fresh source fingerprint before installation.
The reviewed source fingerprint across `convex/` and `src/lib/domain/` is `87eeef6a304abc3f1fcf33a506c294f8feec199bd6711f597b4721b0c354bca8`; ignored `artifacts/report-rollout-inventory.json` retains the complete identifier inventory.

| Module | Additional functions |
| --- | --- |
| `artifactDelivery` | 6 |
| `captures` | 8, including internal expiry |
| `dispatch` | 5 |
| `evidenceRetention` | 2 |
| `recovery` | 7 |
| `replayVideos` | 13 |
| `runs` | 2, execution and spending |

A full source sync also installs the current schema/indexes, HTTP routes, current implementations of existing functions and both screenshot cleanup jobs in `convex/crons.ts`.
The cleanup jobs run every 15 minutes and can physically delete eligible screenshot files; this effect needs explicit inclusion in any approval.
No worker or paid browser is started by this review, and no installation has been performed.
