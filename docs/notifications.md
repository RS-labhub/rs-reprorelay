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

## Real delivery acceptance

`bun run test:live:notifications:preflight` reuses the existing normal sign-in, membership checks, personal inbox reads, anonymous/foreign-team denials and desktop/reload/mobile checks with application writes blocked.
Set `REPRORELAY_LIVE_NOTIFICATIONS_APPROVED=true` only for an authorized read-only acceptance invocation; the existing dedicated test accounts are loaded directly from the ignored environment by Bun and passed to the normal sign-in form without logging values.
On Windows the command selects the existing Node browser runtime after Bun loads the environment because older Bun cannot create Playwright's Chrome pipes; it selects that runtime before any browser launch or sign-in rather than retrying authentication.
The delivery scan checks at most five shared teams, their newest-50 issue-history windows and five newest issue candidates per team, using each recipient's newest-50 inbox window.
Its result names the scan limits, returns a nonzero blocked result when no eligible issue is observed and never infers delivery from empty windows or creates a historical outcome.
The fresh 2027-01-01 preflight confirmed two distinct configured identities, three authorized inbox reads including a nonowner, anonymous and foreign-team denials, two desktop/reload/mobile checks, one existing shared team, zero observed issues in its bounded history and zero inbox entries, with zero page errors and zero application writes.
An initial Bun browser launch failed before any sign-in submission; the subsequent Node browser invocation made exactly two sign-in submissions and no application mutation.

`bun run test:live:notifications:delivery` is the separately gated write acceptance command.
It requires `REPRORELAY_LIVE_NOTIFICATIONS_APPROVED=true`, `REPRORELAY_LIVE_NOTIFICATION_DELIVERY_APPROVED=true`, `REPRORELAY_NOTIFICATION_TEAM_ID` and `REPRORELAY_NOTIFICATION_RUN_ID`; select the exact existing team/run privately in the local environment after operator review, without copying values into chat, command arguments or the public build log.
The selected run must already have a genuine terminal issue recorded through the ordinary independently approved and claimed lifecycle, with the report author also the requester and the second configured identity the approver, so two accounts exercise all selected recipient roles and participant deduplication.
Both identities must still be current members, both exact-run notifications must be unread and distinct, and requested/approved/claimed/terminal audit actors and times must match the stored records.
Missing approval or scope stops before browser creation; missing records, absent delivery, stale membership, duplicate items, already-read items, incomplete lifecycle or mismatched context stop before any state-change attempt.

The proposed write scope is exactly four successful own-item changes, read then unread for each recipient, plus two cross-recipient calls expected to return `NOT_FOUND` even if the caller is the owner.
Each successful change is made through the real notification button and followed by a real reload, an authorized persisted-state query, a same-ID/single-entry check and confirmation that the other person's state is unchanged.
Exact-run links must open the selected authorized run without changing its read state.
A one-use browser gate permits only the pending exact `notifications:setRead` argument tuple and at most two changes per account; unrelated mutations/actions, component overrides, expanded arguments and reconnect replays are blocked.
The command restores unread only by completing the two reviewed toggles, never through automatic cleanup or retry after an uncertain response; if interrupted, report the stage and submission counters and reconcile the stored state before another invocation.
Credentials, ordinary tokens, record IDs, report titles and raw errors stay out of output, captures, traces, videos and storage-state exports.

This command does not request, approve, claim, complete, fail or expire a run and cannot create its prerequisite issue; it performs no membership change, backend sync, worker enablement or paid browser call.
Fresh approval for an actual issue-producing stored run must separately identify its target, immutable plan, independent approver, worker and any paid budget; the consumed direct DocManager diagnostic allowances do not authorize one.
The operator-selected inert DocManager proposal is documented in `NOTIFICATION-DOCMANAGER-RUN-REVIEW.md`: one public `/login` assertion with an explicitly labelled deliberate mismatch, current hook/identity/installation blockers and a proposed one-session allowance, without any stored request or execution approval.
Removal/rejoining acceptance remains a separate explicit membership-change scope and is never inferred from current-member or foreign-team checks.
The delivery/write branch is prepared with local negative safety regressions but remains unexecuted against the live backend until these prerequisites and approvals exist.
Final local validation on 2027-01-01 passed `bun run check` with lint, both TypeScript projects and 1,050 tests across 67 files, including 31 acceptance-boundary cases; `bun run build` and all 24 selected synthetic notification Chrome checks also passed.
