# Screenshot retention and physical cleanup

## Implementation and installation boundary

The screenshot retention job is implemented in `convex/crons.ts`, `convex/evidenceRetention.ts` and `convex/lib/evidenceStorage.ts`.
The operator-approved full development sync on 2027-01-02 installed these functions, the `evidence.by_expiry` and `evidence.by_storage` indexes, the `evidenceFiles` and `evidenceRetentionCursors` tables and both scheduled jobs.
The sync completed with strict typechecking and analyzed bindings; fresh read-only metadata confirmed all 100 named functions and three HTTP routes on the development backend matching the frontend, as recorded in `CLOUD-DEVELOPMENT.md`.
Actual cron execution, physical deletion and real screenshot storage acceptance remain unverified; installation does not establish that cleanup is current.
The interval jobs first run when installed, so approving installation also authorizes deletion of already-expired screenshots on that backend.
No machine scheduler, local-original deletion, backup configuration, restore, external service or browser execution is started by this implementation.

## Deadlines and bounded work

Content access expires seven days after the initial upload, using the existing `EVIDENCE_RETENTION_MS` constant.
Reads and sharing fail at the authoritative deadline even while physical deletion is waiting for a successful cleanup tick.
Independent sharing replaces the original atomically and preserves that initial deadline.

Two internal cron jobs run every 15 minutes, without a user session, client-selected team, clock, storage ID or batch-size argument.
Each job processes one indexed, bounded page in its own transaction:

1. `expire private screenshots` calls `internal.evidenceRetention.purge` to inspect at most 20 expired evidence records across teams and erase their stored bytes and content metadata.
2. `expire owned screenshot files` calls `internal.evidenceRetention.purgeFiles` to inspect at most 20 due evidence-owned file records and erase abandoned blobs, residual deleted-record content or tracked evidence whose expiry metadata was lost or incorrectly extended.

The maximum per invocation is 20 candidate records/files, or 40 across both jobs in an interval, with no self-scheduling continuation, unlimited scan or browser retry.
Two server-owned scan rows preserve each page's fixed cutoff and continuation cursor until the end of that scan, so a full page of conflicts cannot permanently hide later valid files.
Newly due rows join a following scan; future-dated scan state is reset before reading so it cannot make fresh content eligible.
The jobs can run in either order, and a file deleted by one job is absent from the other's next authoritative read.
The original tracked deadline remains authoritative for the second pass.
Fresh blobs and files outside the ownership registry are excluded from that pass.
Physical removal normally follows the next successful tick, but backlog, conflicts, service downtime and transaction failures can delay it; seven days is the access deadline, not a guaranteed disk-erasure deadline.
Legacy referenced files have a capacity of 80 records per hour through the first pass; newly tracked files can also progress through the second pass.
The fixed limits intentionally cap scheduled resource usage rather than promising unlimited immediate deletion.

The returned `{ expired, orphaned, blocked, hasMore }` contains counts only.
`hasMore` means eligible work or a blocked conflict remains after this invocation; the next ordinary tick provides bounded continuation.
Operators must inspect cron history/failures and investigate repeated backlog or nonzero `blocked` before claiming that physical cleanup is current.
Automated alert delivery is not implemented by this slice.

## Ownership, orphaned files and failures

Each new manual or worker-artifact screenshot upload writes an `evidenceFiles` ownership record in the same transaction as the blob, evidence record and upload audit.
The record binds the exact storage ID to its evidence ID, team and original deadline, without a filename, URL, screenshot bytes or content fingerprint.
Independent review deletes the old blob/ownership record and registers the replacement at the unchanged deadline in that same transaction.
Explicit deletion removes the current blob/ownership record immediately rather than waiting for the cron.

If the evidence record disappears or stops referencing its tracked original, the registry retains enough ownership information to remove that abandoned file at the original deadline.
The cleanup rechecks current references using `evidence.by_storage` before deleting an orphan.
Unexpected team/evidence ownership, duplicate ownership rows or multiple references block deletion and require operator investigation; a caller cannot repair this by supplying a preferred team or storage ID.
Scan progress moves past blocked candidates, while recurring scans revisit unresolved conflicts and count-only `hasMore` continues to report outstanding work.
Deletion helpers also reject conflicting references during explicit removal and replacement review.
The cron never assigns a team to an unidentified file merely because it is a PNG or is old.

Existing referenced screenshots do not need a registry backfill to expire: their existing positive `expiresAt` values are covered by the global expiry index.
Unreferenced legacy storage files have no trustworthy ownership record and remain outside automatic deletion.
Legacy records with missing, zero or otherwise invalid deadlines also require review; existing access checks continue to withhold content with missing or elapsed deadlines.
The operator must privately inventory these exceptions, establish ownership and age from trusted records, and approve exact deletion or a separately reviewed migration; this implementation does not silently adopt files or provide a blanket storage purge.
The same rule protects unrelated storage, including recording chunks.

Missing blobs reconcile as successful removal only when the authoritative storage metadata confirms absence.
Other storage and audit failures propagate and roll back that job's entire batch, including earlier deletions, ownership rows, tombstones and scan progress; another job's already committed batch remains committed.
A later cron tick can safely retry database cleanup; it never claims runs, changes observations, renews leases, starts browser sessions or repeats browser actions.
Cleanup works even when a team, run, report or target is missing, because disposal uses the evidence/file ownership rather than requiring a valid reproduction context.

Lifecycle tombstones retain team/run linkage, uploader/reviewer attribution, the assertion identity where present, deletion time/reason and audits, while dropping storage references, expiry, dimensions, byte counts and artifact fingerprints.
Repairing residual bytes on an already-deleted record preserves its original deletion time/reason.
System events use `system:evidence-retention` with `evidence.expired` or `evidence.orphan_deleted`; user-triggered deletion retains the authenticated actor.
No image bytes, paths or signed links enter cleanup output or audits.

## Local originals and received copies

The remote deadline begins at upload and does not govern `artifacts/<runId>/`, files selected manually, operating-system caches or copies already received by a browser or another person.
Those copies remain the operator's responsibility; this implementation does not claim scheduled local-file cleanup.
The local operating policy is to remove original screenshot bytes no later than seven days after capture, or earlier after an explicit disposal decision, with a separately approved exception if a longer hold is required.
Uploading, sharing, copying or retrying a lookup must not reset that capture deadline.
An active or ambiguous handoff is reconciled using its existing metadata-only status path, without keeping pixels indefinitely or repeating the upload/browser run.

Before removing local data, identify the exact owned run directory and receipt-backed regular files, confirm that no process is writing them, and follow the canonical-directory, link, ownership and unchanged-file-identity rules in `src/lib/factory/worker-artifact.ts`.
Reject redirected directories, symbolic links, junctions and multiply linked files rather than following them; these checks do not certify Windows ACLs or defend against a malicious process using the same account.
Preserve the minimal submission/confirmation state needed to prevent upload replay; do not remove or reset submission markers to make a handoff appear unattempted.
Legacy/unreceipted files need an explicit inventory and disposal decision, with no recursive wildcard deletion, filesystem-wide discovery or following of links/junctions.
Previously downloaded copies require deletion by their holder; revocation or remote expiry cannot recall them.
Ignoring `artifacts/` in Git prevents ordinary staging, but does not exclude it from workstation backups, sync clients, development capture or disk snapshots.

## Backups and restore

Application-level `storage.delete` does not erase provider backups, exported archives, filesystem snapshots, recycle bins or previously downloaded files, and is not secure disk wiping.
Exclude screenshot originals and evidence storage bytes from optional backups/exports by default; keep application metadata backups separate where the provider supports excluding file storage.
If an operator explicitly needs a screenshot-containing backup, record its owner, encrypted destination, access restrictions, included capture/upload deadlines and final disposal date before creating it.
Do not refresh a screenshot's lifetime by copying it into a newer archive; backups containing it must be deleted or have those bytes removed by the original deadline, or the operator must document an explicit retention exception rather than claim seven-day physical deletion.
No backup schedule, export, provider retention setting or disk policy was inspected or changed here.

The installed upstream Convex `database/backup-restore.mdx` guide says backups can include file storage, weekly snapshots can outlive seven days, and restoring leaves existing files while reuploading missing snapshot files.
Consequently, restoring a snapshot can resurrect an early-deleted screenshot or leave unidentified storage behind even when access expiry would still deny an older image.
Before reopening restored evidence access, keep the restored environment isolated, retain original deadlines, reconcile a trusted post-snapshot deletion ledger, and drain due cleanup batches until `hasMore` is false and conflicts are resolved.
Reset the two internal scan cursors before draining a restored or migrated database so an old cursor cannot skip restored rows or refer to an obsolete index range.
This is an operator release procedure, not an implemented automatic restore hook or access gate.
If the current deletion ledger cannot be established, discard the restored screenshot bytes before enabling evidence access instead of guessing which early deletions were lost.
Inventory and reconcile unidentified files left by restoration separately; the ownership job intentionally does not erase unrelated storage.
Backend configuration and cron code must also be checked after a restore because data backups do not include those settings or pending scheduled functions.

## Validation

Run `bun run test tests/convex/evidence-retention.test.ts tests/convex/evidence.test.ts tests/convex/worker-artifact.test.ts` for synthetic storage contracts, then `bun run check` and `bun run build`.
The retention contracts cover both internal schedules, argument rejection, deadline boundaries, quarantine/shared expiry, progress past blocked pages, late arrivals, restored scan state, legacy references, tracked orphans, unknown-file preservation, missing/extended metadata, duplicate ownership, absent parents/files, cron ordering, concurrent maintenance and transactional failure rollback.
They use generated synthetic PNGs and `convex-test`, and do not prove live cron execution, provider disk wiping, local-original disposal or backup erasure.
Live installation and safe-file verification remain separate unchecked acceptance criteria in `TODO.md`.

On 2027-01-01 all 66 focused evidence/worker-artifact Convex contracts passed, including 30 retention cases after additional review exposed blocked-batch starvation, duplicate ownership ambiguity, incorrect disposal counts and stale deletion metadata.
The retention-only candidate based on committed baseline `5b05913` then passed `bun run check --maxWorkers=2`: lint, both TypeScript projects and all 1,082 tests across 68 files, followed by a successful production `bun run build` with optimized compilation, TypeScript and route generation.
Earlier filesystem-test failures were resolved using process-local ignored workspace TEMP/TMP directories, and the validation copy used the documented Turbopack dependency root for its linked installed packages; no filesystem guard or failing assertion was weakened, environment file copied, dependency installed or product configuration changed for those accommodations.
The passing candidate excludes unrelated pending work and establishes local synthetic acceptance, while backend installation, real storage behavior, local-original automation and backup guarantees remain separate acceptance criteria.
This slice changed no browser interface, so browser tests were not rerun.
