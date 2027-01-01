# Private replay video

This slice implements consent-bound replay recording, private ingestion, independent review and playback locally.
The backend changes are unsynced, no real account or stored clip has been used, and no paid recording was started for this work.
Backend installation, the storage backup policy and real two-account acceptance remain release gates in TODO.md.
Reporter-step attachments and the unrelated paid diagnostic MP4 keep their existing lifecycles.

## Consent and worker boundary

The saved report's manual plan editor has an initially unchecked recording choice and a separate acknowledgment that the exact approved target is authorized and safe to record without private data or signed-in content.
Changing either choice invalidates the local preview.
`runs.request` stores recording consent on the immutable run only when both acknowledgments are true; a different current admin or owner must explicitly approve the recording choice with that plan.
The backend repeats consent, approval, tenant, target and plan checks at claim and repeats current claimant, membership, enabled-target and lease checks at every ingestion boundary.
When a durable browser-session lifecycle exists, ingestion also requires its confirmed closed state.

Ordinary workers and the automatic dispatcher skip video requests.
The local single-run extension requires an exact run, the existing execution and spending opt-ins, `REPRORELAY_ENABLE_REPLAY_VIDEO=true` in both server and CLI environments, and a final `--record-video` flag.
The operator procedure, only after separately authorized execution and spending, is `bun run factory:once --execute --run-id <id> --record-video`.
This document does not authorize setting those flags, installing backend functions or starting a paid session.
Pairing confines the worker to the selected team and exact run; video operations cannot accept a different team, run, storage ID, path or function name from the CLI.
Recording reserves an additional sixty-second transfer window within the existing five-minute lease and checks the capability lifetime before claiming.

Playwright records a fresh unauthenticated browser context at 1280 by 720, with no audio, browser trace, DOM snapshot, target credentials or reused profile.
The existing origin, request-method, popup, download, WebSocket, service-worker and ninety-second page watchdog restrictions still apply.
Anchor's provider-native recording stays disabled.
The installed Playwright version encodes VP9 WebM; the validator also supports the bounded VP8 variant.
An operator must install the Playwright-compatible FFmpeg binary and pass the local synthetic recorder check before requesting a live recorded run.
The CLI and browser adapter check the installed Playwright registry's exact FFmpeg selection before pairing or allocating a paid session; this check never downloads or installs a binary.
The local validation used an existing system FFmpeg copied into an ignored workspace runtime directory, without downloading or modifying the normal Playwright cache.
CDP recording against the actual paid provider remains unverified.

Only a validated clip from successful browser execution and confirmed cleanup is forwarded, including a completed assertion mismatch.
Execution or cleanup failures discard the temporary video rather than presenting it as a complete replay.
Video transfer has one bounded attempt, sequential chunks and no application retry; lost responses stop the upload sequence.
If media ingestion fails or becomes uncertain after browser cleanup, the worker still records the validated assertion results once, then reports reconciliation required without failing or replaying those browser observations.

## Validated private storage

`convex/replayVideos.ts` reserves one lifetime video record per consented run, anchored to its team, report, target, uploader subject and exact uploader membership.
All public operations authenticate the current identity and check current database membership; WorkOS role claims supply no application authority.
Only the original uploader with current developer-or-higher membership and current admins or owners can inspect quarantine.
A replacement membership does not recover private uploader access, and retaining the uploader subject prevents self-review after rejoining.

The 25 MiB limit exceeds Convex's 16 MiB mutation file and function-argument limits.
Ingestion therefore writes at most fifty 512 KiB parts, with each blob and its ownership row committed atomically in one mutation.
Parts are immutable, sequential and never selected by caller-provided storage IDs.
No upload URL, download URL, storage ID, file name or browser connection URL is returned to the application or CLI.
Short final parts cannot be followed by more parts, duplicate parts and second uploads are refused, and deleted records cannot be reopened.

An authenticated action assembles the bounded internal manifest, reads only those registered files, validates the actual EBML/WebM container and frame headers, computes a clip digest and commits quarantine only after rechecking current authorization, lease and immutable part counts.
Validation requires one VP8 or VP9 video track, bounded dimensions and duration, valid first keyframe dimensions, monotonically bounded frame times, no audio, no lacing, no attachments or chapters, and only narrowly accepted encoder/duration metadata.
Malformed, truncated, oversized or unsupported inputs never become playable and their registered parts are deleted.
This is structural validation, not full codec decoding, sensitive-data detection or proof of browser provenance.
Actual decoding remains a playback requirement, and independent reviewers must delete clips containing sensitive content; video redaction is not implemented.

## Review, delivery and errors

Run details exposes video only for runs whose stored request included recording consent.
Report history links the stored request to Run details and does not infer a clip from saved steps, consent, approval or pairing.
No frames load until an authorized person explicitly opens the clip or starts whole-clip review.
Missing, unshared, ingesting, deleted, expired, denied and unavailable records have distinct truthful states without substituting a screenshot or diagnostic recording.

Sharing requires a different current admin or owner, the exact immutable clip digest and three explicit attestations: the whole clip was watched, all content was checked for sensitive data, and the clip should be shared with current team members.
An actor-membership-bound review receipt requires complete contiguous byte delivery and at least the clip duration to elapse before sharing can commit.
The browser additionally requires actual ended playback, complete played ranges, sufficient normal-speed playback time and no speed change; hidden tabs pause playback and seeking cannot skip unwatched frames.
Server elapsed-time and byte receipts cannot prove that a malicious reviewer watched the pixels; the independent review decision remains an audited human attestation.
Sharing rechecks every registered file's presence and size and never changes the original deadline.

`/api/workspace/video` verifies the current WorkOS session and calls user-scoped Convex operations, with no admin key or public object URL.
Every streamed portion rechecks identity, membership, parent scope, visibility, digest, deletion and expiry, and appends its delivery audit atomically.
GET and HEAD support a single whole, open-ended or suffix byte range with 200, 206 and authorized 416 responses; multipart ranges are refused.
Responses use private no-store headers, same-origin resource policy, no-referrer and nosniff, with no CORS grant or token in the URL.
An initial failure returns no video bytes; lost access or storage during streaming terminates the stream without retry.
Playback or decode errors discard review eligibility and show a sanitized recovery message.
Connection, membership, record, expiry and sharing changes unmount the player, stop media loading and clear obsolete attestations; late opens cannot restore a disposed viewer.
Already delivered browser buffers or copies held by authorized people cannot be recalled by later revocation or deletion.

## Retention, deletion and backups

The server fixes expiry at seven days from the initial ingestion reservation; upload completion, reading and sharing cannot extend it.
Reads and sharing deny access at the deadline even when physical cleanup is delayed.
Atomic scheduled mutations clean abandoned ingestion after two minutes and clean the complete clip at its original deadline, including partial files and review receipts.
Explicit deletion by the original current uploader with write access or a current admin or owner performs the same bounded transactional removal after consequence review.
Deletion retains only lifecycle metadata and audits, leaves reports and run results intact, and blocks empty-team deletion while the video tombstone remains.
An audit failure rolls file, part, review and lifecycle changes back together.

Worker-local video copies are removed in `finally`, including copies created before validation or upload failure.
Private scratch directories carry a versioned marker, and failed cleanup retains recovery metadata.
The next opted-in recorder allocation or `bun run video:purge-local` checks at most fifty matching directories and removes only day-old, correctly marked directories containing known regular video files.
Unknown files, symlinks, linked files and unmarked directories are preserved for manual inspection, with no recursive deletion or arbitrary path argument.
This is recovery on the next cleanup invocation, not a guarantee that a stopped machine removes files at a particular wall-clock time.

The application policy is seven-day online access, no automatic export or backup copy, and no user-facing restore of a deleted clip.
Actual Convex snapshot retention, provider physical deletion latency, operator filesystem backups and storage inclusion settings have not been inspected or verified.
Before enabling persistent video, the operator must document those actual retention values and provider deletion behavior and explicitly accept the residual backup lifecycle.
A restore must stay isolated from user access while original deadlines and early-deletion records are reconciled; expired, previously deleted or uncertain clips must be discarded, original quarantine must not become shared, and retention must never restart.
No backup configuration, provider purge or restore operation was performed for this implementation, and no immediate backup-erasure claim is made.

## Local acceptance and remaining release checks

The reusable synthetic generator is `bun run video:fixture`; its fixed page makes no external navigation and uses no accounts or application data.
`bun run test:browser:video` runs only the local replay-video fixture server and Chrome tests.
The structural boundary fixture in `tests/fixtures/synthetic-webm.ts` is explicitly not decoding evidence; the generated Playwright clip is actual silent synthetic video.
Local evidence covers negative authorization, consent and independent approval, full 25 MiB multipart ingestion, whole-clip sharing, member delivery, range handling, access loss, expiry, deletion rollback and scratch cleanup.
The generated 8.12-second, 320 by 180 VP9 WebM is 42,585 bytes and passed structural validation, complete FFmpeg decoding and actual local Chrome playback.
All 140 selected synthetic Chrome regressions passed across Reports, Approval queue, Connected queue, Runs, execution handoff, screenshot evidence and replay video, including all 29 video cases.
Eight current light/dark review captures at 1440, 1024, 390 and 320 pixels passed overflow and page-error checks, and inline Impeccable review accepted the preserved Evidence Workspace after fixing checkbox spacing and adding player focus treatment.
The single changed-UI detector pass reported existing shared-stylesheet advisories and no findings in the added video components or new style rules.
Final check, build, browser and visual-review outcomes are recorded in TODO.md and the build log after execution.
The final `bun run check --maxWorkers=2` passed lint, both TypeScript projects and all 1,380 tests across 86 files, and the final `bun run build` passed with the private video route included.
Earlier local attempts found fixture typing/padding errors, the installed Playwright VP9 format, missing default-cache FFmpeg and restricted browser startup; all were resolved before the final results, with a dedicated fixture port avoiding occupied shared test servers.
No backend sync, real account/storage mutation, paid session, deployment, commit, push or external report was performed by this slice.

Separate approval is still needed for the exact backend diff, real stored file/account mutations and any paid execution allowance.
Real acceptance must use two distinct existing test identities with current Convex memberships and approved nonsensitive test material, without screenshots, traces, videos or logs of their sign-in credentials.
Verify default-off recording, independent video approval, exact-run CDP recording, private uploader/admin access, outsider and viewer quarantine denial, actual full playback, independent sharing, current member playback, revocation, expiry, physical deletion and provider/session cleanup before enabling the format.
The backup and restore policy above must be completed before treating this as release-ready persistent media.

Pre-commit verification on 2027-01-01 used an isolated video candidate on committed baseline 9ad6a11, preserving recovery, recorded-observation and screenshot-delivery commits while excluding pending dispatcher, spending and retention changes. It passed clean lint, both TypeScript projects, all 1,269 tests across 81 files, the production build and all 134 selected synthetic Chrome checks, including all 29 replay-video cases. The backend additionally denies recording-capable generic claims without an exact run ID. An initial candidate test expected a dispatcher-only argument and was corrected for the isolated API; sandboxed fixture startup stalled, and the final browser run used scoped local process access and dedicated port 3158. These bounded local results do not establish exhaustive edge-case coverage or live provider acceptance. The user explicitly authorized this local video commit; backend installation, real two-account/CDP acceptance and provider backup/deletion verification remain unchecked, with no push or deployment authorized.

The first video commit attempt was rejected by Git because the independently authorized dispatch commit advanced HEAD concurrently; no video commit was created by that attempt. The final candidate preserves dispatch/spending commit 33b03f1 and all earlier commits, excludes pending screenshot-retention changes, and passed clean lint, both TypeScript projects, all 1,352 tests across 85 files, the production build and all 62 replay-video/execution Chrome checks, including all 29 video cases. One concurrent lint invocation encountered Playwright replacing its test-output directory; the unchanged rerun passed. Live installation, two-account/CDP recording and provider backup/deletion acceptance remain unchecked.
