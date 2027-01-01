# In-app issue notifications

## Recipients and persistence

The operator selected the report author, run requester and approving teammate on 2027-01-01.
When a run first records an assertion mismatch, execution failure, cleanup failure or explicit lease expiry, its terminal mutation creates one notification for each distinct participant who currently belongs to the run's team.
The worker receives an item only if they are also one of those participants.
Passing assertions, cancellations, awaiting approval and an elapsed client clock do not create issues.
Existing terminal runs are not backfilled.

Convex persists notification IDs, team ID, recipient membership ID, exact run ID, issue kind, recorded time and an optional read timestamp.
Recipient subjects and roles are derived on the server, never accepted from a notification client.
Creation, the terminal run transition and its audit event share one transaction.
An indexed membership/run lookup deduplicates participants and repeated creation without resetting read state.
Read/unread changes affect only the caller's current membership and append an audit event atomically; setting the existing state is a no-op.
Shared audit events identify only the membership and a generic notification state change, without an issue ID or a read/unread value.
Reading or opening the inbox does not mark items read; the explicit control does.

## Access and lifecycle

Every list and state change requires identity, active database membership and a matching team/run/report/target relationship.
Only the recipient can list or change their items, including when their current role is viewer.
Team owners cannot inspect another member's private inbox or mark their items read.
Membership removal immediately denies access; rejoining creates a new membership and does not restore the previous inbox.
The interface discards notification context on team, role, account, connection or membership changes and hides obsolete data on read failures.
Persisted rows have no automatic expiry in this slice; inaccessible old rows retain only references and read state, with no copied report text, email, screenshots or credentials.
Run and team deletion policy remains separate; missing, invalid or foreign related records are withheld.

## Presentation and bounds

The shared workspace topbar provides a compact notification bell throughout the selected-team workspace, opening a native popover with the existing exact-run view and explicit read/unread actions.
On mobile, the bell sits directly before the navigation menu in a single header row without search; resizing preserves the notification controller and pending/uncertain write locks.
The notification panel is capped at 320px below 768px, with at least 24px side clearance, compared with a 440px desktop cap; positioning reads the same CSS sizing values so the smaller panel stays anchored and inside the viewport.
An exact missing notification-query function produces setup guidance rather than an access/connection diagnosis; structured membership/session denials and unknown read failures retain separate sanitized recovery messages and never expose cached items or raw provider diagnostics.
Opening the popover does not move the overview; Escape, outside click and an explicit close control dismiss it, and an unread badge describes only the newest-50 window through the bell description.
Long titles use a bounded preview while their full literal text remains accessible and available in run details.
It shows the latest 50 stored notifications for the current membership and discloses when older or inaccessible entries were omitted.
Unread counts describe only displayed entries, never the whole inbox or team.
Read state persists across reloads and devices through Convex, without browser storage or optimistic success claims.
Pending or uncertain state changes prevent duplicate submissions and workspace navigation; failures are sanitized and are never automatically replayed by application code.
The separately approved development installation on 2027-01-01 added both notification functions through one frozen-candidate sync, preserving all 53 existing functions and the environment files.
Two distinct real test accounts passed three authorized personal inbox reads, including a nonowner read, one foreign-team denial, anonymous denial and both desktop/reload/mobile UI checks, with zero page errors and zero attempted application writes (`tests/live/notifications.mjs`).
Both inboxes were empty, so actual recipient delivery, deduplication and persisted read/unread changes remain unverified against the live backend; local Convex contracts cover those behaviors synthetically.
Hosted releases use the coordinated frontend/backend build and notification contract gate in `docs/RELEASING.md`, keeping backend installation out of the customer flow.
Email, third-party delivery, browser push, historical backfill, live account writes and actual run execution remain outside this verified scope.

## Connected stored-run regression evidence

The later `tests/pipeline/local-factory.test.ts` extension follows an actual local browser timeout through the single-run worker and public request, independent approval, claim and failure mutations under `convex-test`.
It checks three distinct participant inboxes, exact-run inspection and history, personal read persistence, denied and revoked access, deduplication and ambiguous failure responses without replay.
`tests/browser/stored-run-failure.spec.ts` separately follows the notification link into the actual connected Runs component and checks denied, foreign and lost-access details without implicit writes.
These are synthetic local records and identities, not live cloud delivery or an imported DocManager diagnostic.
See `STORED-RUN-FAILURES.md` for validation and the remaining separately authorized real-execution acceptance.
