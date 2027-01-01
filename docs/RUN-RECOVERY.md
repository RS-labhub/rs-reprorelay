# Interrupted-run and orphan-session recovery

This is a local, unsynced extension for the approved worker path.
It does not authorize paid execution, a backend sync or a hosted executor.
Convex remains the authority for run state, membership, leases and recovery budgets.

## Durable resource observations

The worker records `creating` before sending Anchor's session POST and records a validated provider session ID before returning a CDP connection for browser work.
A lost intent acknowledgement stops before the POST; a lost creation response leaves `creating`, which means allocation is uncertain, not that no session exists.
Malformed responses with a usable ID and failed ID acknowledgements get one bounded cleanup attempt, without exposing the transport for execution.
The session ID is stored in the run's private recovery field, omitted from ordinary `runs.get` and recovery context responses, and never written to logs or audit payloads.
CDP URLs and credentials are never persisted.

Successful DELETE or HTTP 404 can produce a `closed` observation, but only after the persistent acknowledgement succeeds.
Unknown responses preserve uncertainty; browser transport closure, an elapsed lease and the configured three-minute provider timeout never establish vendor termination.
Worker and explicit recovery closures have separate sources, and an operator's provider-account review is labeled `operator_review`, not a verified API response.
Existing pre-extension claims without tracking remain `untracked`, and no session identifiers are reconstructed for them.

## Interrupted runs

Each newly claimed run schedules one fixed internal expiry mutation in the same transaction as its claim, spending reservation and audit.
The task checks the exact run, original lease deadline and running status before recording `lease_expired`; terminal outcomes and changed leases are left alone.
Expiry records the normal audit and participant issue notifications atomically and never executes the plan or calls Anchor.
The separately integrated dispatch extension also stops an associated worker when that extension is present.
`recovery.reconcileExpired({ teamId })` is the explicit admin/owner fallback for older claims, with an indexed maximum of twenty elapsed leases and one truncation sentinel per invocation.
Its `hasMore` response requires another explicit request; it starts no loop or retry and leaves missing lease metadata for investigation.
Scheduled tasks use existing server-owned records, while every public recovery boundary checks authenticated identity and current database membership.

Running records and any `creating` or `active` session hold the team's execution slot.
A terminal failure with an unresolved session still blocks new claims, completion refuses unresolved tracked sessions, and failures retain spending reservations and claim counts.
There is no requeue, browser-action resume, recreated session, automatic POST retry or automatic DELETE retry.
The worker reserves sixty seconds for cleanup and recording of its closure, within the existing five-minute lease; execution and credential budgets remain finite.

## Explicit orphan cleanup

The guarded local production broker exposes `POST /api/workspace/recovery` only when `REPRORELAY_ENABLE_SESSION_CLEANUP=true` and the existing local broker configuration is enabled.
It needs the normal signed-in browser session, an exact same-origin JSON request and `{ teamId, runId, cleanupReviewed: true }`.
It uses the server's existing Anchor key and the user's Convex JWT, independently of the session-creation gate, and accepts no client-selected session ID, function, credential or URL.
No new UI is added in this slice.

`recovery.reserveCleanup` rechecks current admin/owner authority, exact team/run scope and the absence of a live worker lease before returning the stored ID.
It atomically records expiry when needed, reserves one sixty-second cleanup window and consumes one of three lifetime recovery attempts for that run.
Only a confirmed reservation permits one exact-session DELETE with a fifteen-second deadline.
`finishCleanup` binds the acknowledgement to that exact attempt and actor, rechecks current membership and rejects stale, overlapping or elapsed reservations.
A failed DELETE records uncertainty without claiming closure; a lost reserve response issues no DELETE, and a lost finish response requires a context read rather than another write.
A process crash leaves the reservation durable; after its deadline another explicit request may consume the next attempt, with no budget reset.
The three-attempt cap excludes the original worker's single finally cleanup attempt.

Unknown IDs cannot be enumerated or deleted through this route.
An admin/owner must inspect the provider account, confirm that the exact interrupted allocation is absent and call `recovery.confirmAbsent` with the current `expectedCreationAt` and `providerAbsenceReviewed: true` after lease expiry.
This snapshot-bound attestation is audited as `session.absence_reviewed`, preserves the failed run and attempt count and releases the slot without claiming a DELETE occurred.
The same explicit review is available after the cleanup budget is exhausted, but cannot override a live lease or active cleanup reservation.
A false worker or operator assertion remains possible: these authenticated observations are not provider attestation or a network sandbox.

## Validation boundary

The pre-commit review expanded focused coverage to 62 cases, including cleanup-actor demotion/removal/rejoining, audit rollback at all recovery writes, exact cleanup deadlines, preservation of completed observations, missing lease metadata, unfinished HTTP bodies, lost final acknowledgements, malformed intent acknowledgements and allocation that settles after cancellation.
Coverage is bounded to the following contracts; it is not a claim that every possible edge case or live-service interleaving has been tested.

| Boundary | Covered behavior |
| --- | --- |
| Authorization | Anonymous, forged-role viewer, outsider, foreign team/run, another claimant, membership removal and role loss during cleanup |
| Resource identity | Persisted intent before POST, durable known ID before CDP, malformed and unknown creation outcomes, no provider IDs in ordinary reads |
| Lease expiry | Original-lease guard, terminal-result preservation, duplicate no-op, missing lease investigation and explicit twenty-record batch bound |
| Cleanup races | One reservation at a time, stale/elapsed acknowledgements, crash deadline, three-attempt cap and rollback on audit failure |
| Provider uncertainty | Failed/stalled DELETE, unknown ID, lost creation/cleanup replies and late allocation disposal without connection or replay |
| HTTP boundary | Separate opt-in, same origin, signed-in actor, explicit review, bounded body and operation deadlines, validated acknowledgement and reservation shapes |
| Manual review | Exact creation snapshot, explicit admin review, no live lease override, separately labeled attestation and retained failure |
| Browser continuation | One local execution, interrupted reporting, recorded expiry, blocked admission and one explicit mocked cleanup |

Actual provider allocation/termination, live scheduler delivery, real process termination with a running backend and hostile infrastructure conditions remain unverified and require separately authorized service tests.

Tests use synthetic Convex identities, mocked Anchor responses and local Chrome fixtures.
On 2027-01-01 all 42 focused recovery/Anchor contracts passed, followed by a passing shared `bun run check --maxWorkers=2` with lint, both TypeScript projects and all 1,299 tests across 83 files, a passing production build, all eleven no-spend local pipeline scenarios and all seven selected worker/reproduction Chrome and production HTTP regressions.
The interruption pipeline executes a local browser once, preserves a synthetic known orphan after lost failure reporting, records expiry, blocks the next claim and acknowledges one explicit mocked cleanup without replaying the plan; its global Node-fetch guard and loopback-only application requests passed.
Initial validation exposed two return-type errors in the new pipeline fixture, corrected before the passing run; an existing artifact descriptor catch also incorrectly translated `RECONCILE_REQUIRED` into `INVALID_ARTIFACT`, and now preserves the uncertainty signal without weakening filesystem checks.
Restricted external-temp filesystem checks were replaced by a process-local ignored workspace TEMP/TMP, concurrent shared-tree type/lint changes and a build lock delayed complete validation, and the first HTTP test followed an AuthKit sign-in redirect before it was corrected to stop at the authentication boundary.
The final browser test processes exited and their ports 3100, 3101, 3102 and 3147 had no listeners.
Live provider cleanup, actual process-crash recovery against a running backend and installation of the new fields, indexes, functions and scheduler remain separate acceptance gates.
No artifact retention, disk deletion, provider listing, infrastructure monitoring or deployment is implemented by this slice.

## Recovery-only commit acceptance

The authorized pre-commit review used baseline `5b05913` plus recovery changes only, preserving unrelated pending work in the shared checkout.
The isolated candidate passed `bun run check --maxWorkers=2` with clean lint, both TypeScript projects and all 1,103 tests across 70 files, `bun run build`, all ten candidate pipeline scenarios and all seven selected Chrome/HTTP regressions.
Its 62 focused contracts are documented above; no test result establishes exhaustive coverage or live provider termination.
The candidate omits the uncommitted dispatch worker integration, video, spending, retention, artifact-delivery and workflow extensions; their shared-tree evidence and earlier artifact-descriptor correction are separate from this commit.
No backend sync, paid session, live provider cleanup, deployment or push was performed for this review.
