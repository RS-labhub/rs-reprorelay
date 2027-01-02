# Architecture: a review-gated software factory

## Foundation boundaries
Next.js provides local HTTP entry points and WorkOS redirects. Convex owns shared state.
The local operator's single-shot CLI now pairs with a local Next.js broker using an in-memory, short-lived capability; the WorkOS bearer token stays on the authenticated server.
The broker forwards only fixed user-scoped Convex operations and never uses a Convex deploy/admin key or bypasses membership checks.
The CLI/broker, authenticated JSON approval API, and Worker pairing workspace screen are locally implemented; real two-user authorization and authenticated pairing smoke tests remain pending, as documented in `docs/connections.md` and `TODO.md`.
Mastra validates approved reproduction plans and derives summaries of recorded terminal observations; no model calls are needed in this slice.
Entire development capture is opt-in for both OpenCode and Codex, with process-scoped launchers, guarded Codex hooks and early returns in both OpenCode plugin entry points.
`bun run codex:tracked` uses a dedicated Codex process, while `bun run opencode:tracked` uses a private OpenCode server.
Ordinary launches skip capture, and this setup conversation is excluded.
Codex hook approval and real selected-session verification remain pending as documented in `docs/ENTIRE-SETUP.md`.

## Personal session verification

The account Sessions control uses the server-only `/account/sessions` route to require fresh WorkOS email verification before revoking one other session or all other sessions, preserving the server-derived current session.
The fixed Client GraphQL adapter uses the existing AuthKit user bearer; it checks the provider's active current session, bounds response bytes and time, and never forwards a client-provided operation or identity.
A sealed HttpOnly, SameSite Strict challenge cookie binds the person, current session, exact target and deadline; only a successful WorkOS `VerifyCurrentEmail` result can precede the bound revocation mutation.
The browser clears obsolete codes and session context, cancels the browser challenge explicitly, and requires reload after uncertain writes without retrying a possible sign-out.
Profile and Security retain the official widgets, while the installed Sessions widget was replaced because it exposes no email-verification requirement.
Local route and synthetic browser acceptance passed; real inbox delivery and code-completion acceptance remain separate, and this application gate does not change WorkOS's provider-wide policy.
See `docs/ACCOUNT-SESSION-VERIFICATION.md` for the installed upstream contract, failure behavior and evidence boundaries.

## Current cloud development state
On 2026-12-30 the operator approved local Next.js with the existing selected Convex cloud development backend, one bounded backend sync and isolated records for real two-user UI checks.
Strict one-shot sync with analyzed bindings passed, all 15 checked membership/queue/run/evidence/proposal/verification functions were present in cloud metadata, and a direct anonymous membership query was denied.
No backend selection or environment files changed; workers and Anchor remain disabled, and authenticated multi-user/storage/proposal/verification outcomes remain unverified.
`docs/CLOUD-DEVELOPMENT.md` records the operating mode and remaining real-session acceptance matrix.

On 2027-01-02 the operator-approved full development sync installed the reviewed report-management, capture, dispatch, recovery, video, artifact and retention contracts, including the two screenshot-cleanup schedules.
After correcting the helper paths to `convex/lib/{evidenceStorage,runRecovery}.ts`, the one-shot sync completed with strict typechecking and analyzed bindings, leaving environment files unchanged.
Fresh read-only metadata confirmed the frontend-matched backend exposes all 100 source-defined named functions and three HTTP routes, including public report editing/deletion, all seven public capture functions and dispatch overview.
Post-sync check passed lint, both TypeScript projects and 1,400 tests across 87 files, and production build passed; real authenticated CRUD/capture, storage effects and scheduled cleanup execution remain unverified.
No worker or paid browser was started by this installation.

## Mastra: local today, deployable server-side
Mastra is not restricted to local development and does not require an LLM for deterministic workflows.
The single-run CLI and local dispatcher reuse `src/mastra/invoke.ts` to invoke the registered reproduction workflow and independently reject changed plans; browser execution happens afterward, outside Mastra retries.
The authenticated Node.js route `/api/workspace/observation` now connects the existing two-step `recordedObservationWorkflow` to the existing Run outcome section, adding a derived assertion count or the distinct recorded execution, cleanup or lease-expiry category without changing the saved outcome.
Its server-only adapter uses the current verified WorkOS user token for the existing membership-authorized `runs.inspect`, `runs.get` and `teams.members` queries, validates the exact terminal fields against inspection's atomic team/report/target/plan join, and sends only the bounded plan and recorded result or failure code to Mastra.
The adapter independently binds validated output to a frozen input, then rechecks the session, database membership identity/role and exact source snapshot before returning an uncached response within eight seconds.
The browser allows ten seconds including bounded response reading, revalidates exact inspected/raw source and assertion alignment (including report/target references with identical displayed text), and disposes request state on record, roster, role, team, account, session, connection or query changes; unavailable summaries leave authoritative Run details intact.
No summary path claims a run, writes a terminal outcome or notification, starts a browser, calls a model, accesses a repository or shares tenant data through a cache; both registered workflows explicitly validate inputs and disable generic restart recovery, and application workflow logging is disabled.
Mastra is externalized on the Next.js server and reached through a `server-only` import boundary, while client components and Convex query/mutation handlers use only portable data contracts.
There is no deployed Mastra endpoint or hosted worker in this foundation.

For a future approved deployment, short workflows can run server-side alongside Next.js, or the application can call a secured Mastra service running in a Node.js-compatible environment, including Mastra Platform or self-managed infrastructure.
Long browser runs should use an explicitly triggered worker/service with appropriate execution time limits rather than depend on a short-lived web request or a visitor keeping a page open.
A future deployed frontend can coexist with a local operator worker, but the current broker requires a separate local Next instance rather than exposing credential pairing on a public host.

Convex remains the authority for memberships, independent approvals, immutable plans, leases, and application run state regardless of where Mastra executes.
If workflows need restart-safe suspension/resumption or shared state across instances, configure a supported durable Mastra storage adapter for runtime snapshots; this does not replace Convex authorization or grant permission to retry browser side effects.
Hosted execution needs an approved worker identity and credential lifecycle, protected artifacts, network isolation, cleanup/reconciliation, spending controls, and explicit deployment approval.
Model-backed planning and proposal generation are later opt-in capabilities, not requirements for deploying the existing deterministic workflow.

Documentation basis: the installed Mastra guides at `node_modules/@mastra/core/dist/docs/references/docs-server-overview.md`, `integrations-frameworks-next-js.md`, and `docs-storage.md` describe Node.js-compatible deployment, direct server-side Next.js integration, and persistent workflow storage respectively.
The local observation integration also follows the installed workflow/step/run API references, Next.js Route Handler and server/client boundary guides, and Convex's server-side authentication and consistency guide; separate HTTP reads are compared rather than treated as a single transaction.
Implementation and hosted-verification milestones are tracked separately in `TODO.md`.

## Data graph

The selected-team Factory workspace joins membership-authorized targets, reports and pending queue reads with the newest bounded worker registrations and terminal outcomes.
The screen remains read only; an explicitly started, paired local dispatcher separately polls for independently approved work within its session allowance and the shared run-admission bounds.
Worker heartbeats, last reported stages and recorded outcomes are distinct from the explanatory stage list; queued plans alone do not establish worker availability, and stored proposal review does not apply code.
See `docs/FACTORY-WORKSPACE.md` for bounded windows, role-aware navigation and validation scope.
`teams → memberships / targets / reports → runs → events / patchProposals`
Each child is anchored to a team. Queries use team-scoped indexes; looking up a report or run first
still requires membership of its team. Targets are exact origins registered by admins/owners;
arbitrary client URLs do not become executable targets.

## Local worker broker

Screenshot delivery has a separate SaaS-compatible grant transport, documented in `ARTIFACT-DELIVERY.md`.
The signed-in application authorizes a ten-minute proof hash bound to one prepared image, completed run, assertion step, team and original database membership, while the worker retains the proof only in memory.
Convex HTTP actions check that delegated identity and current membership before accepting bounded bytes, then atomically consume the grant with quarantine storage; fresh read-only grants reconcile uncertain attempts without replay or pixels.
The dedicated `/app/artifact` approval page and `bun run artifact:deliver` caller leave execution broker permissions and lifetimes unchanged, preserve independent sharing review and require a separate reviewed backend installation before live use.
`src/lib/factory/worker-broker.ts` owns bounded pending pairings and capabilities; a process-wide owner in `src/lib/integrations/worker-server.ts` shares that state across route bundles and invalidates it on restart, owner revision, or configuration change.
The HTTP guard requires explicit opt-in, loopback origin/Host consistency, a single production-mode local Next process, no known hosted/cluster environment, and separate browser-session versus CLI-capability credential modes.
The broker is unavailable under development hot reload; multiple instances, public proxies/tunnels, persistent credential storage, and hosted workers are outside this implementation's scope.
Browser approval is a same-origin JSON mutation that verifies the real session JWT and rechecks the requested team's database-backed membership before granting developer-or-higher access to the exact single-run or bounded automatic-dispatch scope created by the CLI.
One-time redemption issues a capability bound to the selected team and original session; a synchronous state reservation prevents concurrent claims and confines subsequent dispatch claims to the approved allowance after confirmed outcome recording.
The broker relays fixed generated operations for team lookup, claims, outcomes and scoped worker registration/heartbeat/progress/stop, plus the separately documented session-recovery and exact-run video handoffs; the CLI cannot supply arbitrary function names, actor identities, approvals or a new backend URL.
The claim response is narrowed to the bound run ID, immutable plan, and lease; result validation and all persistent permissions remain enforced by Convex.
Capabilities expire no later than ten minutes from approval or the verified WorkOS JWT expiry minus a safety margin, whichever is earlier; redemption never extends this deadline, local sign-out invalidates that session's state, and ambiguous network responses require reconciliation without automatic retries.
The CLI requires execution opt-in before pairing, retains its capability only in-process, and no longer reads `REPRORELAY_WORKER_TOKEN` or trusts an environment-supplied team ID.
This is a local credential transport, not an independent execution identity, cryptographic evidence attestation, immediate global revocation service, or production network sandbox.

`scripts/factory-dispatch.ts` adds an explicitly started local automatic executor, with one-to-five claim allowances, no lifetime extension, five-second confirmed-empty polling and ten-second heartbeats.
Convex stores worker registrations bound to the creator's current membership record, atomically consumes allowance at claim and records ordered execution stages and terminal worker/run transitions.
Stale presence, interrupted claims and uncertain writes never release a run or authorize replay; `docs/AUTOMATIC-DISPATCH.md` defines the local contract and separately gated installation/live acceptance.

The local approved-replay extension accepts an optional exact run scope at CLI pairing creation and preserves it through request context, redemption, grant and atomic claim, with no fallback to another queued request.
Browser approval cannot replace that scope, and both broker and CLI reject a different returned run ID before browser execution.
`runs.execution` provides current membership-authorized advisory eligibility with an explicit client-time snapshot, while `claimNext` independently rechecks coherent report/target/plan context, fresh independent approval, current approver authority, the execution slot and rolling claim cap using its own clock.
Queued Run details provides a separate read-only availability check through the guarded authenticated `/api/workspace/execution` route, which confirms the operator's server gate after scoped Convex authorization and always leaves worker presence unconfirmed.
An enabled gate never means a worker exists, and the existing exact-run inspection and recorded lifecycle remain the source for Running and terminal results without invented browser-step progress.
Missing functions, denied access and obsolete query context hide the handoff, and no view starts a worker, enables paid execution, creates a browser session or enables vendor recording.
See `docs/REPLAY-EXECUTION.md` for the local contract and separately gated backend installation and live acceptance.

## Monetary admission

The local monetary-admission extension reserves a reviewed maximum run cost against one fixed $5 USD lifetime team allowance, shared by all members, in the same Convex transaction as the claim and audit.
Exact single-run and automatic-dispatch claims share this gate; failures, uncertain outcomes, membership changes and calendar boundaries never refund or reset reservations.
Missing or expired private pricing and legacy teams without reconciled balances block execution; `runs.spending` checks current database membership before exposing only that team's balance.
See `docs/SPENDING-LIMITS.md` for the bounded provider profile, public-repository policy and separately required installation, pricing review and live validation.

## Roles
| Operation | viewer | developer | admin | owner |
| --- | --- | --- | --- | --- |
| Read team reports, events, proposals | yes | yes | yes | yes |
| Submit reports, queue/execute approved plans | no | yes | yes | yes |
| Approve runs and review patch proposals | no | no | yes | yes |
| Register/disable approved targets | no | no | yes | yes |
| Manage another member's access | no | no | no | yes |
| Rename the team | no | no | no | yes |
| Leave own team (not the last owner) | yes | yes | yes | yes |

Team creation atomically makes its authenticated creator the owner. The last owner cannot be demoted.
An owner grants membership by known WorkOS subject in this slice; email invitations/WorkOS webhooks are future work.
No public function accepts an arbitrary author/actor identity as authority.

The local `teams.rename` extension requires current database owner membership through `team:rename`, compares the expected current name, trims and bounds the replacement to 1 through 80 characters, and commits the name with a `team.renamed` audit atomically.
The team ID, memberships and related records remain unchanged; a no-op does not add another rename audit, and stale, revoked, nonowner and deleted-team contexts are denied.
Overview exposes the owner pencil and inline Save name/Cancel editor without a dialog, discards obsolete drafts and uses the existing pending/uncertain navigation locks without application-level retries.
Eight Convex tests and synthetic browser checks validate this locally; the operator-approved full development sync on 2026-12-31 installed the mutation, with 53 functions confirmed on the frontend-matched backend and no removals.
The operator first confirmed renaming in the existing signed-in browser; on 2027-01-01 at 06:01 UTC the automated owner acceptance also passed normal test-account sign-in, one isolated team creation and inline rename, page reload, persisted-name and unchanged-ID/owner-role checks, with zero page or Convex console errors.
The test team remains retained; the command starts directly at `/sign-in`, makes no automatic authentication or mutation retry, and leaves real nonowner rename denial as a separate acceptance check.
The post-sync anonymous membership query was denied without an identity override.

### Owner-delegated invitations

The approved 2026-12-31 development backend includes `teams.confirmProfile`. The workspace now calls it on the first authenticated opening of a directly granted membership after showing who can see the name and verified email. A URL alone cannot initiate this confirmation. The mutation binds the current subject to the exact membership and writes the confirmation and audit atomically. See `docs/team-invitations.md` for automatic roster updates, legacy joins and profile visibility.

The local extension adds owner-configurable invitation capacity and expiry, a bounded recipient list, audited removal of unused grants and membership-scoped authenticated profiles. It defaults to one account and 24 hours. Only owners can receive verified teammate emails, inspect invitation participants or manage invitations. See `docs/team-invitations.md` for sign-in claims and schema requirements. The historical installation below covers the earlier single-use contract only.
The operator selected owner invitations after confirming second-account sign-in on 2026-12-30; `convex/invitations.ts` adds owner-issued 24-hour, single-use viewer/developer/admin grants and owner-only metadata/revocation.
Authenticated nonmembers may inspect minimal invitation context and accept only their own membership through the secret-bound delegation, rechecking the issuing owner's current database authority and exact reviewed snapshot; this is not an open team query, self-selected role or general access-management permission.
The browser generates a secure random token, keeps its owner copy only in memory and supplies a digest for storage; `/join` captures/removes the fragment before any sign-in action and requires explicit inspection and confirmed acceptance.
Membership, consumption and audits are atomic; invalid/expired/revoked/consumed links, stale owner/snapshot context, existing membership and limits fail closed.
The `invitations` table/indexes/functions are a later change set, installed on the same selected cloud development backend only after specific operator approval; metadata confirms all five functions and anonymous inspection is denied.
The subsequent operator-driven two-real-profile UI walkthrough confirmed explicit viewer joining, nonowner UI restrictions/reactive roles, removal/reload cleanup, consumed/revoked-link inspection refusal, complete-ID access and sign-out, while direct authenticated backend role/isolation denial and actual 24-hour expiry remain unverified.
The initial exit-zero/no-installation CLI invocation was not accepted as success; a separately approved standard `bunx` attempt installed both indexes with analyzed bindings, and post-sync check/build passed without changing environment files or enabling execution.
See `docs/TEAM-INVITATIONS.md`; known-ID owner grants remain available, while deletion policy and full WorkOS invitation/webhook integration remain pending.

### Explicit self-departure, local unsynced extension
`teams.leave` is a narrow self-removal exception to owner-only management of other members, not a new `member:manage` grant for viewers, developers or admins.
The mutation derives the departing subject from authenticated identity and current database membership, requires explicit review bound to the exact team name and ID, protects the last owner with a bounded indexed owner read, and deletes only that membership with an atomic `membership.left` audit.
Concurrent co-owner departures cannot remove both owners, duplicate submissions cannot append duplicate departure audits, and audit failure rolls the membership removal back.
Overview uses the existing consequence dialog with an initially unchecked keyboard-accessible attestation; roster/team/name/role/query/session/connection changes discard obsolete review, and pending or uncertain writes prevent repeated submission and workspace navigation.
Confirmed departure immediately hides settings even before membership subscription updates; the identity-scoped team list then removes the selected team's content reactively.
Leaving does not delete reports, runs, evidence, proposals, invitations or audit history, cancel work, undo approvals, revoke a retained broker capability immediately or guarantee termination of an external browser; later authorized operations still recheck database membership.
This change set is local and unsynced, separate from the installed invitation functions; cloud installation and real-user departure remain unchecked in `TODO.md`, with procedure and limits in `docs/TEAM-LEAVE.md`.

### Strict empty-team deletion, local unsynced extension
The operator selected Empty delete + lifecycle plan: `teams.deletionContext` and `teams.deleteEmpty` permit only the current sole database owner to close an empty team after exact displayed/typed-name review and explicit attestation.
Bounded team-indexed reads reject any other membership or target/report/run/evidence/proposal/invitation record, including closed metadata and orphaned references; no child, artifact or audit row is silently removed to satisfy eligibility.
Deletion atomically marks the team terminal, retains its owner membership for audit-only access and appends `team.deleted_empty`, with rollback on audit failure and race protection against new memberships/targets/invitations.
Shared `requirePermission` now checks active team existence and rejects the terminal marker or retained-only membership for ordinary operations; `teams.mine`, creation limits and invitation acceptance use `memberships.by_subject_retained` to separate active memberships from audit-only records, and invitation inspection rejects deleted context.
Only `teams.deleted` and `teams.deletionAudit` expose bounded deletion metadata/audits to the current matching retained owner; knowing a team ID, previously belonging or supplying a role claim grants no historical access.
The four new endpoints, optional schema markers, membership index, shared authorization and invitation compatibility changes remain unsynced, and real deletion is unverified; a P2-only candidate or prior invitation approval does not authorize installing the mixed worktree.
`docs/TEAM-DELETION.md` describes exact behavior, bounded 20-record/100-event audit windows and the absent dedicated audit browser; `docs/TEAM-LIFECYCLE-PLAN.md` is a non-executable archive/cascade proposal with undecided retention and running-work policy, not a restore/purge API or scheduler.

## Run lifecycle
`awaiting_approval → queued → running → completed | failed`
`awaiting_approval | queued → cancelled`
Approvals bind to an immutable plan stored on the run. An admin other than the requester approves it.
The target must still be enabled when approved, claimed, and completed. An atomic claim grants a short-lived
lease to the claiming subject; only that subject can complete the run while the lease is valid.
Expired claims are not automatically retried (external browser operations are not exactly-once).
Mark expired runs failed and request a new approved run after checking vendor sessions.
The local recovery extension persists session-creation intent and known IDs before execution, schedules one guarded expiry per claim and offers explicit admin/owner reconciliation in batches of twenty, without replaying browser actions.
Unresolved sessions retain the execution slot after terminal failure; exact-session cleanup has three durable reserved attempts, and unknown allocations require a separately labeled provider-account review before the slot can be released.
See `docs/RUN-RECOVERY.md` for local-only installation status, deadlines, uncertain outcomes and the cleanup opt-in.

The later run-admission safeguards are a local unsynced extension: one unresolved running run per team, at most five committed claims in a rolling 24-hour window and approval no older than 30 minutes at claim time.
`runs.claimNext` checks current membership before bounded team/status and `events.by_team_kind_at` reads, then commits the running reservation, lease and claim audit atomically; failed or expired claims are not refunded, and elapsed leases do not free concurrency without an explicit terminal transition.
The existing run-or-null transport remains unchanged, with null meaning no admitted run rather than an empty queue; `docs/RUN-SAFEGUARDS.md` records exact boundary semantics, recovery and separate installation/live-service gates.
These execution-count controls are not a currency cap, vendor termination guarantee or permission to enable unattended execution.

## Browser boundary
Plans contain only navigate, click, and assert-text steps; small limits on selectors, text, and number of steps. Anchor creates a bounded session; Playwright connects via CDP. Target-origin routing rejects cross-origin requests, cross-origin redirects, WebSockets, popups, service workers, non-HTTPS and syntactically private-network targets.
A local DNS preflight also rejects non-public resolved addresses, but is not a remote-browser network sandbox. Only GET/HEAD transport is allowed in this slice; mutating forms/API calls are deliberately blocked. Local fixture tests are a separate explicit adapter against loopback only. No tunneling/provisioning happens automatically. Sessions are deleted in finally; cleanup failures surface as failures, never silent success. Do not log provider responses/CDP URLs. Production readiness still requires infrastructure-level egress policies, DNS-rebinding defenses and per-team spending controls; application URL validation alone is not sufficient.

## Evidence and proposals
The local reporter-step capture extension links a separate task screen from a saved report while preserving manual plan entry.
An explicitly installed target script and origin/window/session-bound handshake collect only consented supported click selectors; the reporter removes steps, writes expectations, previews the exact bounded plan and explicitly saves a quarantined attachment.
The save mutation rechecks current database membership, report/target ownership and target capture opt-in, accepts only the reviewed plan and commits the attachment, audit and scheduled fixed expiry atomically.
Minimal member-scoped receipts support uncertain-save reconciliation and confirmed deletion; no raw sequence, removed selector, sharing operation, run request or execution is part of saving.
Capture tombstones also block strict empty-team deletion.
The local Session history extension adds metadata-only report history, explicit membership-authorized audited step reads, independent sharing of the immutable reviewed plan and an explicitly confirmed shared-capture run request through the existing `runs.request` approval gate.
History considers twenty attachments plus one truncation sentinel and ten validated resulting runs plus one sentinel per attachment through `runs.by_team_capture`; missing, denied, unshared, expired and deleted content is hidden without a public delivery URL.
Sharing preserves the seven-day deadline, explicit deletion and scheduled expiry remove both shared and quarantined plans, and copied run snapshots remain with that retention consequence disclosed before the request and deletion.
The new source contracts remain unsynced and validated locally with synthetic Chrome and convex-test evidence, not real target installation or authenticated capture; the later exact-run video extension adds local consent-bound recording, private multipart WebM validation, independent whole-clip review and member-only range delivery as documented in docs/REPLAY-VIDEO.md, with installation, real-account/CDP acceptance and backup-policy gates still open.

The worker records bounded assertion outcomes. Screenshots stay under ignored `artifacts/<runId>/` locally;
they are not public share links.
The local-only private-evidence backend in `convex/evidence.ts` adds manual PNG quarantine, independently reviewed replacement sharing, member-authorized byte reads without public URLs, a seven-day deadline and bounded explicit deletion with atomic audit records, as detailed in `docs/PRIVATE-EVIDENCE.md`.
These functions and the new evidence indexes were installed by the approved 2026-12-30 cloud development sync, but behavior is still tested only with synthetic files, Convex mocks and a separate browser fixture; the workspace wires explicit evidence controls, but the worker does not forward artifacts and no actual private artifact was uploaded or delivered.
The user-selected Evidence section lives inside validated terminal-run details, loads metadata without fetching pixels, and requires explicit image requests; server-derived action hints supplement mutation authorization, byte responses bind team/run/evidence/state/expiry, and browser decoding checks the bounded PNG dimensions before drawing a canvas.
Independent admins/owners add keyboard-editable opaque masks, prepare an in-memory flattened PNG, explicitly attest to that copy and confirm team sharing; edits invalidate preparation, masks are burned into exported pixels, transparency flattens to white, and the original quarantined file is deleted in the sharing transaction without an expiry extension.
Closing, expiry, record/query/team/role/session/connection loss or denied access disposes obsolete bitmap/canvas/review state; pending and ambiguous requests use scoped run/workspace navigation locks with no application-level replay.
Metadata stripping and manual pixel review are not automatic sensitive-data detection; the source-defined screenshot retention job and local-original/orphan/backup policy are documented in `EVIDENCE-RETENTION.md`, with installation and running-backend storage validation still pending.
The bounded internal job expires referenced screenshots and proven-owned abandoned files without changing run state or guessing ownership of unrelated storage; machine-local deletion, backup erasure guarantees, recording integration and installation/live verification of orphan-session recovery remain separate work.
No automated screenshot sharing is permitted.
Patch proposals are inert text with base commit and evidence run; admins approve/reject and cannot auto-apply them. A worker's result is an attributable observation, not a cryptographic attestation.
The local review-only workbench uses authenticated member-scoped `proposals.forRun` and `proposals.inspect`, with a newest-50 team/run index and independent selected detail, to display stored suggestions beneath evidence in completed run details.
Both reads validate tenant-consistent completed run/report/target/plan/result context; invalid proposal text/history withholds content, and full supplied revisions remain explicitly repository-unverified.
The changed `proposals.review` contract requires a different current admin/owner, unchecked inert-review attestation and exact displayed proposal/evidence snapshot, with decision and audit persisted atomically; the previous snapshot-free argument shape is rejected.
Reactive record/context changes invalidate review, pending/uncertain decisions share evidence/run/workspace locks without application-level replay, and accepted/rejected remain review states rather than code application or verification.
These proposal functions, contract changes and index were installed by the approved 2026-12-30 cloud development sync, but review behavior remains validated only with synthetic/mock data; `docs/PROPOSAL-REVIEW.md` records limits, tests and the separate live-verification gate.

## Same-target verification

The user selected a Verification extension inside Run details, using the same registered target and an explicitly chosen fixed path, not another origin or a verification chain.
`verification.request` requires developer-or-higher database membership, an independently approved completed original mismatch, consistent tenant/report/target/plan/result context and exact reviewed source snapshot before atomically creating an awaiting-approval child with copied actions/assertions and request audits.
The optional `runs.verification` relationship freezes that source snapshot, and existing approval/claim/completion transitions recheck it rather than inheriting approval or weakening leases and target checks.
`verification.context` provides bounded team/source-indexed metadata and independently selected comparison; derived Verified assertions requires a valid completed child, fresh independent approval and all copied assertions passing against the original mismatch.
The result is not a persisted verified-fix state or proof of application, repository revision, deployment or trusted execution; source drift and invalid context fail closed, and pending/uncertain requests share evidence/proposal navigation locks without replay.
The implementation was installed by the approved 2026-12-30 cloud development sync, while behavior remains local-test-only; `docs/VERIFICATION.md` describes the contract, synthetic preview and deferred live/paid execution gates.

## App surfaces

### Personal issue notifications

The local notification extension records one membership-bound item per run for each distinct current report author, requester and approver, as selected by the operator on 2027-01-01.
`convex/lib/notifications.ts` creates the bounded recipient set in the same transaction as `runs.complete`, `runs.fail` or `runs.expire`; only validated mismatches and recorded execution, cleanup or lease-expiry failures qualify, without historical backfill.
`notifications.list` and `notifications.setRead` recheck identity, active database membership, personal ownership and consistent related records; read/unread state persists in Convex and cannot be inspected or changed for another member.
Shared audit events identify only a generic membership notification-state change, without a run, issue ID or read value.
Removal denies access immediately, and a replacement membership cannot recover old notifications because recipients bind to the original membership ID.
The selected-team topbar bell opens a native popover with a newest-50 window, explicit partial/omitted wording and exact-run navigation without implicitly marking read; its badge is window-scoped and the overview does not shift when opened.
Account, team, role, access and query changes dispose obsolete context; pending or uncertain saves use the existing workspace navigation locks without application retries.
The explicitly approved frozen-candidate development sync on 2027-01-01 installed both notification functions, preserving all existing functions and environment files; two real test identities passed authorized/nonowner reads, foreign-team and anonymous denials, reload and mobile UI checks with no application writes.
The returned inboxes were empty, so live issue delivery, deduplication, exact-run issue inspection and read-state persistence remain unverified; email, third-party delivery, workers and paid browser execution remain outside scope.
Hosted release builds coordinate frontend/backend rollout and validate notification contracts before publication, as documented in `docs/RELEASING.md`; no visitor or browser action installs backend functions.
See `docs/notifications.md` for the persistence, retention and access contract.

### Workspace topbar and search

The local topbar extension retains the existing navigation and overview, placing page context, workspace search and the personal notification bell in a shared row.
The refined mobile header omits search below 768px and places the bell directly before the navigation menu; desktop search is capped at 288px with a Cmd/Ctrl+X hint and shortcut that preserves Cut in editable fields and respects write locks and open modal dialogs.
Resizing into mobile closes search and disposes its query/results, while notification controllers stay mounted across breakpoints so pending/uncertain state changes retain their lock lifecycle.
Selected-team tools render into the header through a portal that retains the original profile-visit gate, record-navigation context and scoped write locks.
Search mounts existing authorized `reports.list` and six status-scoped `runs.history` subscriptions only while open with at least two typed characters; one set of bounded reads serves subsequent text changes without per-keystroke backend query arguments.
It validates each returned team and requested history status, searches the newest 100 reports and up to 50 runs per lifecycle state, shows at most five matching reports and five runs, and explicitly discloses older omissions.
Results are navigation actions rather than commands: exact detail reads authorize the selected record again, and no search action writes, approves or executes a run.
Native top-layer popovers share Escape/outside dismissal and viewport bounds; closing search disposes record subscriptions and its query, while team, role, account, membership, session or connection loss removes obsolete tools.
Missing or failed reads hide previous record results and expose sanitized recovery guidance; pending/uncertain existing mutations disable search and navigation without replay.
This is locally verified synthetic UI behavior, with no backend/schema change, sync or live-account acceptance for the topbar.

### Existing workspace surfaces

The selected-team overview now reads the existing membership-authorized `runs.spending` balance in a Current expenses section, with reserved run costs, remaining allowance and lifetime allowance distinguished from provider invoices.
Billing in the shared team settings navigation retains that summary and adds `runs.spendingHistory`, an independently membership-authorized, fixed-size cursor query over the new `runs.by_team` index with tenant-checked report/target labels and exact-run navigation.
Unknown balances and invalid persisted reservation fields remain unavailable, empty request pages can continue to older reservations, and no page sum substitutes for the authoritative lifetime balance.
Settings remount on identity/team/role changes, query failures hide prior records, and existing session, connection, membership and navigation-lock gates remain in force.
The summary reuses the existing spending query, and the explicitly approved 2027-01-02 development sync installed the history function/index; fresh frontend-matched metadata confirmed all 101 named functions, including the expected public billing history contract, as documented in `BILLING.md`.
Real authenticated billing reads and historical spending reconciliation remain separate from this installation evidence.

The foundation exposes JSON status/health and auth endpoints; `/app` now mounts the authenticated WorkOS/Convex provider and the initial team workspace shell.
The refined Evidence Workspace system in `DESIGN.md` retains developer-first structured rows and self-hosted Hanken Grotesk/Commit Mono, with neutral gray/charcoal navigation, black light-mode and white dark-mode primary actions, and consistent neutral charcoal dark surfaces.
The compact shared team selector sits above Workspaces with a matching-width popup; the selected team's membership role sits beside the account name, and both Workspaces and an explicit back control return to the list without stale team context.
Team listing/switching and explicit creation use the existing identity-scoped `teams.mine` query and `teams.create` mutation; the selected real record supplies its visible role and complete copyable team ID.
Explicit team, section, report and run selection is carried in bounded URL parameters and can survive refresh only after current identity and database membership checks; no selection or report draft is stored in browser storage.
Team, role, account, session, connection and query changes hide obsolete record context, and removed memberships hide prior details and creation actions.
Shell and settings browser tests use a separate synthetic fixture outside the application route tree; they do not establish real AuthKit/Convex collaboration or live worker pairing.
Selected-team Access settings and Approved targets sections now use existing authorized `teams.members`, `teams.setMember`, `teams.removeMember`, `targets.list`, `targets.register`, and `targets.setEnabled` functions; no backend/schema changes were needed.
Members read settings, only owners change known-user access, and only admins/owners register or toggle targets; UI controls supplement rather than replace Convex authorization.
Settings are remounted on team or role changes and hidden on access/query/session failure; pending or uncertain writes lock navigation until a confirmed result or explicit reload, and late results cannot restore an obsolete form or lock.
Role changes, removals, and target toggles require consequence review; registration requires an unchecked authorization-to-test attestation and does not contact or execute the target application.
The Reports section now reads the existing tenant-scoped `reports.list`/`reports.get` queries and uses separate explicit `reports.create` and `runs.request` mutations, without new backend functions or schema changes.
Report text stays inert; a developer-or-higher author explicitly chooses an enabled approved target, saves the bug, then edits a local bounded plan using shared portable validators and typed click/assert-text controls.
Every edit invalidates the review snapshot; only an explicitly previewed plan can be requested through this UI, and Convex validates it again before storing the immutable `awaiting_approval` run.
Members can inspect stored plan requests, but this section exposes no run approval, cancellation, claim, worker pairing, or browser execution controls; draft state is not persisted to browser storage, and pending/uncertain writes use the same scoped navigation/reconciliation guards as settings.
The separate Approval queue adds a read-only `runs.queue` function that authorizes identity and current database membership before bounded team/status-indexed reads, returning the oldest 50 awaiting-approval and 50 queued records with explicit truncation indicators.
Queue report/target joins are tenant-checked and the stored plan is revalidated; mismatched or invalid context hides child metadata and plan details, while eligible admins can still cancel an orphaned pending record under the existing mutation contract.
The query derives review eligibility from the actual subject, membership, current target status, and stored run state; these UI hints never replace `runs.approve`/`runs.cancel` authorization and atomic state checks.
Approval requires a different admin/owner, exact-plan review with explicit attestation, and a confirmation that an already paired, opted-in worker can become eligible to claim; cancellation is allowed only before claim, with no promise to stop an existing browser.
Review-context changes invalidate the checkbox and close obsolete confirmations, removed/claimed entries hide prior controls, and pending or ambiguous decisions use scoped navigation locks and reconciliation rather than mutation replay.
The queue function is implemented and tested locally and was installed by the approved 2026-12-30 cloud development sync; a missing function still fails closed with an actionable unavailable state, and real two-identity verification remains pending.
The read-only Runs section uses new `runs.history` and `runs.inspect` queries, both authorizing current database membership before team-scoped indexed reads; inspection additionally binds the requested team to the run and validates related report/target/plan consistency before returning joined metadata or assertion data.
History returns the newest 50 requests in a selected lifecycle state with an explicit truncation flag; inspection keeps the selected run subscription independent from that window so state changes do not discard the run merely because it leaves the original filter.
The local Needs attention extension reuses `runs.history` with `status: "needs_attention"`, checks current identity and database membership, and reads at most 51 completed plus 51 failed requests through the existing team/status index.
Only the first 50 requests per state are inspected; validated completed mismatches and failed execution, cleanup or recorded-expiry observations are merged by request time and capped at 50 issues, with five shown before other Overview activity.
Report and app joins retain the inspection tenant checks, and direct inspection uses the independently authorized exact-run query rather than depending on the list window.
The interface always names the limited window, discloses older or omitted rows and unavailable observations, and an empty view does not establish a team-wide zero or successful results; a locally elapsed running lease is excluded until expiry is recorded.
The operator-approved full development sync on 2026-12-31 installed this filter on the existing cloud development backend, with the new argument confirmed in fresh metadata; missing or rejected reads still hide prior issue rows and show recovery guidance, while local synthetic validation remains separate from real authorized-result verification.
The new `events.by_team_entity_at` index retrieves the latest 100 event records for that run's exact team and entity, then displays recognized lifecycle events in recorded-time order, explicitly disclosing older or withheld rows rather than filtering a recent team-wide activity window or fabricating milestones.
Validated result indexes align expected assertions with stored match booleans; completed mismatches, execution failures, cleanup failures and recorded lease expiry remain distinct, passing assertions do not mean a verified fix, and locally elapsed lease warnings never write an expiry transition or imply termination of an external browser.
The section performs no mutations, approval, cancellation, expiry, retry, pairing, execution or artifact fetch; missing/failed queries and team/role/session/connection changes hide obsolete inspection data, and its functions/index were installed by the approved 2026-12-30 cloud development sync without completing real-user verification.
Worker pairing extends the existing shell without requiring a selected sidebar team; the CLI links to `/app?workerRequestId=...`, containing only a public request ID, and page loading reads context rather than approving or creating a request.
The focused task surface uses a separate explicit team dropdown and unchecked phrase-comparison attestation, shows the complete selected team ID and role, explains that the opted-in CLI can continue immediately toward one independently approved run, and never calls a claim or execution endpoint.
Authenticated context includes only non-secret request state, approved team ID, fixed access deadline, memberships, and the server execution-gate snapshot; the screen validates bounded responses and intersects eligible teams with current reactive workspace memberships.
Membership revisions discard review/dialog/in-flight UI state, session or connection loss hides the surface, pending and uncertain writes lock workspace navigation, and an explicit read reconciles ambiguity without replaying approval or revocation.
Only the approving session can revoke local access, including after membership loss; the screen requires consequence confirmation and does not imply that revocation stops an already claimed browser or undoes persistent run records.
Expiry is enforced by the broker and reflected by an advisory local clock, while status reads are explicit rather than a background poll; missing requests are labeled expired or closed rather than inventing a reason.
Synthetic browser and mocked HTTP/backend tests establish local behavior, not real AuthKit-to-Convex pairing or two-user authorization; team-wide audit, running-backend evidence/proposal verification, and cross-run review-alignment comparison remain later workspace slices.
No fake team data or cloud-connected indicators are shown as real.
