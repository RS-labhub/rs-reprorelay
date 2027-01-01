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

An inline Notifications panel is available throughout the selected-team workspace and opens the existing exact-run view.
It shows the latest 50 stored notifications for the current membership and discloses when older or inaccessible entries were omitted.
Unread counts describe only displayed entries, never the whole inbox or team.
Read state persists across reloads and devices through Convex, without browser storage or optimistic success claims.
Pending or uncertain state changes prevent duplicate submissions and workspace navigation; failures are sanitized and are never automatically replayed by application code.
Email, third-party delivery, browser push, historical backfill, backend installation, live account writes and actual run execution are outside this implementation scope.
