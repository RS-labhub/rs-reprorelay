# Notification development installation review

Status: installed on the existing development backend through one explicitly approved frozen-candidate sync on 2027-01-01; real read/denial/reload/mobile acceptance passed, while live issue delivery and read-state mutation acceptance remain open.

## Frozen candidate

Use `artifacts/notification-installation-review/backend-source.zip` and its per-file `manifest.json`.
The candidate starts from the previously approved rename development source archive and adds the notification changes from commit `348ac8c`, while preserving already-installed invitation/profile functions and schema.
It contains 44 source/configuration files, no environment files or credentials, and an explicit backend TypeScript configuration.
Its notification functions, run transitions and portable domain files match the current workspace; the frozen API declaration, schema, teams module, package manifest and root TypeScript configuration differ from later working-tree edits, so the current workspace must not be synced wholesale for this installation.
The backend TypeScript project passed `bunx --no-install tsc --project artifacts/notification-installation-review/candidate/convex/tsconfig.json`.

| Comparison | Recorded result |
| --- | --- |
| Fresh selected development function inventory | 53 functions. |
| Frontend backend versus selected backend | Match. |
| Candidate function inventory | 55 functions. |
| Added public functions | `notifications.list`, `notifications.setRead`. |
| Removed public functions | None. |
| Existing environment files | Unchanged. |
| Provider suspension or risk-control restriction | None reported. |

The fresh read used only the installed CLI's function-metadata operation through the cached Node 22.22.0 runtime, with noninteractive mode and vendor CLI error telemetry disabled.
It did not install code, read application records, change membership, start a worker or execute a browser reproduction.
`remote-summary.json` records the sanitized comparison; `remote-metadata.json` remains ignored and must not be committed.
The comparison establishes current function names, not remote module implementation or active-schema parity.

## Rechecked after the reported notification error

On 2027-01-01 a new bounded read-only metadata operation again confirmed the frontend-matched development backend has 53 functions and is missing `notifications.list` and `notifications.setRead`; no function removal, environment change or provider restriction was reported.
This establishes a missing installation, rather than evidence of an invalid signed-in membership or a broken browser connection, as the notification feature's immediate blocker.
All 44 frozen candidate files still match their reviewed manifest, and its backend TypeScript project passed again.
The candidate retains the existing function inventory and adds only the two notification functions; later reporter-capture and working-tree changes remain outside this proposed installation.
The local UI now classifies the exact missing-function error into setup guidance, retains separate access and generic recovery messages, and caps mobile popovers at 320px versus 440px on desktop.
The operator subsequently approved installation and proper testing, and the one bounded development sync completed as recorded below; local error rendering remains separate from live delivery evidence.

## Approved installation and live result

The installation runner rechecked all 44 reviewed candidate hashes and fresh frontend-matched development metadata before exactly one `convex dev --once --typecheck enable --tail-logs disable` sync.
Post-sync metadata contains all 55 candidate functions, with exactly `notifications.list` and `notifications.setRead` added, no function removed, environment files unchanged and no provider restriction reported.
An initial local helper parse error was corrected before any provider call or sync; the successful runner made one actual sync attempt and no automatic retry.
The backend was installed from the frozen candidate, excluding later recorder and unrelated working-tree changes.
Normal sign-in for the two existing configured test accounts produced distinct real identities and current memberships, with three authorized inbox reads including one nonowner, one real foreign-team `FORBIDDEN` denial and anonymous `UNAUTHENTICATED` denial.
Each account's installed notification panel passed desktop display, a real reload and 390px mobile sizing/navigation checks, with zero page errors and zero attempted application writes.
The live reads returned no notification items, so delivery, duplicate-recipient behavior, exact-run issue inspection and read/unread mutation persistence remain separate unverified live outcomes.
`tests/live/notifications.mjs` retains this bounded read-only acceptance with credentials and ordinary browser tokens only in memory and no private screenshots, traces or session exports.
`docs/RELEASING.md` and the coordinated release scripts include the notification rollout and contract gate before hosted frontend publication; production hosting itself has not been configured or executed.

## Changes included in one installation

The new `notifications` table stores team/run references, the recipient's membership ID, issue type, recorded time and optional read timestamp, with bounded-list and deduplication indexes.
`runs.complete`, `runs.fail` and `runs.expire` create eligible recipient notifications in the same transaction as the terminal run transition and its audit.
The authenticated personal list and state mutation require current active membership and validate recipient ownership and related team records.
Passing runs, cancellation, an elapsed client clock and historical backfill do not create notifications.
Private read/unread changes use generic shared audit events that omit issue IDs and read values.

The isolated notification commit alone is not an installation candidate: its parent predates profile/invitation functions that are already installed remotely, so syncing that source could remove existing functions.
Use the frozen compatible candidate, recheck its hashes and verify the same development selection immediately before any approved installation.

## Proposed installation after explicit approval

Run one `bunx convex dev --once --typecheck enable --tail-logs disable` operation from the frozen candidate through the cached supported runtime, inheriting configuration privately in the local process.
Keep the selected development backend and existing environment files unchanged; stop on source/deployment drift, unexpected schema validation, any function removal or a provider restriction.
Do not start a watcher, run a seed function, enable workers or select a new deployment.
After readiness, perform a fresh read-only comparison for the two new functions and retained existing functions, then confirm anonymous notification reads are denied without an identity override.
Readiness and metadata prove installation only.

## Live acceptance and remaining execution gate

Use the existing two designated environment-configured test accounts through normal sign-in in isolated in-memory contexts, with no private captures, traces, session exports or credentials in logs.
Recheck current Convex memberships and test authorized personal list reads, real nonmember denial and exact-run access for any actual notification already present.
Read/unread persistence may be checked only on an actual item belonging to the signed-in test identity, with a bounded explicit state change and reload; an empty inbox does not verify persistence, delivery or deduplication.
The last completed live history acceptance returned no issues, so existing notifications must not be assumed.
Testing new recipient delivery requires a separately approved real run against an authorized application; the production worker currently uses Anchor and requires separate paid-execution approval.
Testing actual membership-loss cleanup requires separately approved isolated membership changes.
Do not fabricate outcomes, seed terminal runs or use the local loopback fixture's rewritten origin as evidence of live approved-target execution.
Keep the checklist item unchecked until installation and all required live outcomes have execution evidence.
