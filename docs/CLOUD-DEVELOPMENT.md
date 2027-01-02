# Cloud development UI validation

## Current operating mode

### Approved billing development sync, 2027-01-02

The operator explicitly requested pushing the Convex billing changes after the UI reported unavailable cost history.
Preflight confirmed the selected development backend matches the frontend, with all 100 existing named functions present and only `runs:spendingHistory` missing.
The reviewed backend diff adds that membership-authorized read query in `convex/runs.ts` and the `runs.by_team` index in `convex/schema.ts`, without changing execution, payment configuration or existing query contracts.
The one-shot `bunx --no-install convex dev --once --typecheck enable --codegen enable --tail-logs disable` sync succeeded at 12:09:12 UTC, with unchanged source inputs and environment files.
Fresh metadata at 12:10:11 UTC confirmed all 101 source-defined named functions, three HTTP routes and the expected public billing history argument/return contract, with no missing or unexpected named functions.
Post-sync `bun run check` passed lint, both TypeScript projects and all 1,462 tests across 89 files, and `bun run build` passed; the 47 focused billing/spending contracts also passed before installation.
Sanitized evidence is retained in ignored `artifacts/billing-sync-{preflight,receipt,verification}.json`, without backend URLs, credentials or application records.
Reopen Billing or reload `/app` to retry the read after installation; real authenticated history acceptance and historical balance reconciliation remain unverified.
No application-record mutation, worker start, paid service call, frontend deployment, Git commit or Git push occurred.

### Approved report and capture development sync, 2027-01-02

The operator explicitly approved one full development sync covering report editing/deletion, 45 additional functions, the reviewed schema/HTTP/existing-function changes and two scheduled screenshot-cleanup jobs that can delete eligible expired files.
The initial upload was rejected before installation because Convex disallows hyphens in backend module paths; the helpers were renamed to `convex/lib/evidenceStorage.ts` and `convex/lib/runRecovery.ts`, their imports were updated and the corrected candidate passed local validation and a dry run.
`bunx --no-install convex dev --once --typecheck enable --codegen enable` completed successfully at 09:08:41 UTC, with pre-installation candidate fingerprint `ea001be2da7940f3e53c956009a6420c13b6a965908ad757e70f85a53c42bf20` and unchanged environment files.
The sync regenerated analyzed API/server bindings; the ignored `artifacts/report-approved-sync-receipt.json` retains the sanitized successful receipt.

Read-only function metadata at 10:16:27 UTC confirmed that the selected development backend matches the frontend configuration and exposes all 100 source-defined named functions plus three HTTP routes, with no missing or unexpected named identifiers.
The metadata confirms public `reports:update`, `reports:remove`, all seven public `captures` functions (`context`, `configureTarget`, `save`, `remove`, `history`, `read`, `reviewAndShare`) and `dispatch:overview`.
The verifier initially failed because the newly installed HTTP routes have no named-function identifier; handling the installed CLI's HTTP-action variant separately resolved verification without another sync.
The ignored `artifacts/report-post-sync-verification.json` retains only sanitized counts, names and verification flags, with no backend URL, credentials or application records.
This is function-name and visibility verification, not an independent deployed-body/schema comparison.

Post-sync `bun run check` passed lint, both TypeScript projects and all 1,400 tests across 87 files, and `bun run build` generated all 22 application routes successfully.
Earlier focused synthetic Chrome runs passed all 39 report/management/connector and all 64 recorder/history/connector checks; they remain local UI evidence rather than live-account acceptance.
The approved screenshot-cleanup schedules are installed; actual cron execution, storage deletion, real authenticated report editing/deletion and capture acceptance have not been verified.
No real report edit/deletion, worker start, paid browser, frontend deployment, commit or push was performed.
This installation supersedes earlier pending-installation notes for this reviewed checkout; real-service acceptance items stay unchecked in `TODO.md`.

### Automated owner rename acceptance passed, 2027-01-01

The operator-requested `bun run test:live:rename` check passed at 06:01 UTC after normal sign-in with the configured existing test account.
A visible isolated Chrome context created one development team, renamed it through the pencil editor, reloaded and confirmed the persisted name, unchanged ID and owner role, with zero page or Convex console errors.
The test team remains retained, and no access change, deletion, worker or backend installation occurred.
The harness now starts directly at `/sign-in` with bounded navigation and sanitized operation counters; its separate no-approval check still returned exit code 2 before browser launch.
This supersedes the earlier automated owner rename sign-in blocker; real nonowner rename denial requires separate execution evidence, and history-filter acceptance is tracked independently.

### Read-only history acceptance attempt, 2027-01-01

`bun run test:live:history` now signs the designated test accounts into the normal local application in isolated temporary Chrome contexts and uses only ordinary user-scoped query clients for the existing history/inspection functions.
The helper bounds inspected memberships and run details, checks nonowner read access separately from nonmember denial, prevents browser Convex mutations/actions and emits sanitized stages/counts without account details, screenshots, traces or session exports.
The app rejected account 1's configured sign-in with its credentials error, so no authenticated history or access-boundary result is established by this attempt.
An earlier attempt lacked a precise sign-in diagnosis; the bounded diagnostic run identified the rejection, and no further authentication attempt was made.
Correct the stored test-account sign-in configuration before running the helper again; keep the history live-verification item in `TODO.md` unchecked until existing real memberships and denials have execution evidence.
No membership, run outcome, worker or backend installation changed.

### Approved full development sync, 2026-12-31

After the real rename attempt reported a missing `teams.rename` export, the operator explicitly approved syncing the whole current Convex backend.
One `bunx convex dev --once --typecheck enable --tail-logs disable` run through the cached Node 22.22.0 runtime completed with a readiness marker and no provider restriction.
Fresh function metadata confirmed the same backend as the frontend, 53 functions, exactly one added `teams.rename` function, no removals, the `needs_attention` history argument and the `alreadyMember` invitation-inspection result.
Both environment files remained byte-identical, and a public anonymous `teams.mine` query was denied with `UNAUTHENTICATED`, without an identity override or admin application client.
This installs the rename, Needs attention and invitation recovery changes that the earlier local-only evidence left pending.
The operator subsequently retried the rename in the existing signed-in session and confirmed that it worked.
That initial operator-observed live rename success was followed by the successful automated owner rename/reload acceptance on 2027-01-01 documented above; real nonowner write denial remains unexecuted.
Post-sync `bun run check` passed lint, both TypeScript projects and all 721 tests, and `bun run build` passed.

### Approved development installation, 2026-12-30 to 2026-12-31

Two separately approved one-shot syncs used Node 22.22.0 and `bunx convex dev --once --typecheck enable --tail-logs disable` on the selected development backend matching the app URL. The first installed the full local backend and moved from 41 to 51 functions, including `teams.hasLegacyJoin`, `teams.refreshProfile` and `invitations.removeUnused`. The CLI reported new indexes for team activity, claim limits, retained memberships and retired invitations. The second added only `teams.confirmProfile` to the function inventory, reaching 52 with no removals. Both returned readiness and left environment files unchanged.

The operator saw Delete on the revoked invitation and reported a claims error from the former Refresh my profile control. The workspace now reads profiles via WorkOS and allows a direct member to confirm their own membership. On 2026-12-31 the operator confirmed that sharing resolved the missing profile. Owner versus nonowner email visibility still needs separate live confirmation. No invitation deletion, membership change, worker run or production operation was performed by the agent. Installation supersedes older pending-installation notes for this source, including the separate candidate plans below. Behavioral tests with real records remain separate.

### Historical UI readiness and pending backend changes, 2026-12-30

The Reports shortcut uses the existing selected team's Approved targets screen and requires no new cloud function, database field, or index.
When no enabled target is available, admins and owners can open that screen, then separately choose whether to register or enable an authorized application.
Developers and viewers see whom to ask, and navigation cannot bypass a pending or unconfirmed report save.
The empty workspace describes private join codes and links, which represent the same invitation grant.
The latest UI wording and navigation checks use synthetic data only.

The last recorded cloud inventory after invitation installation contained 41 public functions.
The local source declares 48 public queries and mutations across eight modules, with the following seven expected additions and changes to existing behavior.
This list compares local source with recorded installation evidence; it does not establish a fresh remote diff or authorize installation.

| Change | Functions and schema to review | UI and verification scope |
| --- | --- | --- |
| Leave team | Add `teams.leave` from `convex/teams.ts`; the isolated P2 candidate requires no new schema. | Access settings, explicit self-departure, last-owner protection and reactive removal. The isolated candidate has 42 functions. See `P2-INSTALLATION-REVIEW.md`. |
| Empty-team closure | Add `teams.deletionContext`, `teams.deleteEmpty`, `teams.deleted`, `teams.deletionAudit`; add optional `teams.deletion`, `memberships.retainedForDeletion` and `memberships.by_subject_retained`. Review active-team checks in `convex/lib/auth.ts`, membership listing and creation limits, invitation inspection and acceptance, and retained approver handling. | Owner eligibility and typed confirmation require the compatible backend. Historical audit queries have no dedicated browser. Keep non-empty teams blocked. See `TEAM-DELETION.md`. |
| Claim limits | Update `runs.claimNext` and add `events.by_team_kind_at`. | One unresolved running run per team, five claims per rolling 24 hours and approval age at most 30 minutes. A queued run can remain unclaimed. No monetary cap or worker enablement. See `RUN-SAFEGUARDS.md`. |
| Evidence availability | Review `evidence.list` read and review hints for elapsed deadlines and missing storage references. | The viewer still checks expiry; byte access and review require server authorization. See `private-evidence.md`. |
| Worker screenshot handoff | Add `evidence.uploadArtifact`, `evidence.artifactStatus` and optional `evidence.artifactStep` and `evidence.artifactDigest`. Review quarantine, duplicate handling and deletion cleanup in `convex/evidence.ts`. | No production upload transport or automatic sharing. Keep separate from manual evidence and any real file test. See `WORKER-ARTIFACT-HANDOFF.md`. |

Before any real integration work, use the supported Node version in `connections.md` (22.22+ or 24 LTS); this UI pass used the installed 22.20.0 for local checks.
The narrow next release candidate is the isolated Leave team checkout, with separate authorization for fresh read-only comparison and a one-shot development installation.
Compare the selected development backend, function signatures, module fingerprints, schema, indexes and generated bindings against the approved source before installation, and stop on unexplained drift.
Do not use the mixed worktree as a Leave team candidate.
Real membership changes, destructive tests, storage tests, workers, paid sessions and frontend hosting remain separate decisions.

Next.js runs locally at `http://localhost:3000/app` and uses the existing Convex cloud development backend with real WorkOS authentication.
The approved Evidence Workspace design remains unchanged.
This is not a hosted frontend, a production deployment or a cloud browser execution environment.

On 2026-12-30, the operator explicitly approved validating pending source, one bounded sync to the existing selected development backend and isolated development records for two-real-user UI checks.
The one-shot sync completed with strict backend typechecking and analyzed code generation, without changing `.env` or `.env.local` or selecting a different deployment.
An authenticated function-metadata read confirmed the backend matches the app and all 15 checked membership/queue/run/evidence/proposal/verification functions are installed.
A direct anonymous `teams.mine` cloud query was denied with `UNAUTHENTICATED`.
These checks establish installation and anonymous denial, not successful authenticated UI flows or multi-user isolation.

Invitation-specific status on 2026-12-30: the owner invitation and recipient join source is locally validated and now installed through a separately approved bounded development sync, not the earlier one-shot approval.
The other team-access session handed off its source and subsequently began separately requested local-only P2 Leave team work; local P2 completion and validation are now recorded in `TEAM-LEAVE.md`, but `teams.leave` is not installed or covered by this invitation installation evidence.
The invitation review covered `convex/invitations.ts`, the `invitations` table with `by_team`/`by_hash` indexes in `convex/schema.ts`, analyzed bindings and the pending backend function surface; preflight showed exactly the expected five additions to the original 36 functions and no function removals.
Private preflight confirmed the unchanged development selection matches the app URL, the backend WorkOS client ID matches, there are no alternate/privileged overrides, and the local callback remains compatible.
The first Bun-hosted CLI invocation exited 0 without installation markers or generated-binding changes; metadata still lacked invitations, so work stopped and the operator explicitly approved one further standard `bunx` attempt rather than retrying automatically.
That `bunx convex dev --once --typecheck enable --tail-logs disable` succeeded with analyzed bindings and both invitation indexes reported added; post-sync metadata confirmed 41 functions including all five invitation functions on the matching backend, and direct anonymous `teams.mine` and `invitations.inspect` returned `UNAUTHENTICATED`.
Environment files were unchanged, workers/Anchor stayed disabled, no sync watcher was started and no authenticated invitation/member mutation occurred.
These automated checks prove installation and anonymous denial only; the subsequent operator-observed real-session results below are recorded separately, and any later backend sync requires its own reviewed approval.

On 2026-12-30, the operator subsequently confirmed that a second real WorkOS account can sign in successfully.
This is operator-observed live sign-in evidence only; it does not establish shared-team membership, role enforcement, isolation, session refresh, sign-out or independent approval.
The operator reported missing join, leave and delete experiences, so those team-lifecycle slices are prioritized in `TODO.md` before continuing the shared-team matrix.

Workers and Anchor execution remain disabled, and no execution CLI, pairing grant, claim, paid session, target deployment, tunnel, production deployment, commit or transcript upload is included.
No application test records or files were created through the CLI during setup.
The subsequent operator-driven walkthrough used only the real UI to create isolated teams/invitations, accept membership, review role changes, remove access and revoke an unused invitation; no target, report, plan, run, private artifact or paid execution was requested.
Do not use dashboard impersonation, CLI identity overrides, admin-key application clients or exported WorkOS tokens to substitute for real user sessions.

## Run the real UI

The development server started for this handoff listens on loopback port 3000 with both execution flags explicitly disabled in its process environment.
If it has stopped, start one local frontend process from the repository root:

```powershell
$env:REPRORELAY_ENABLE_WORKER_BROKER = 'false'
$env:REPRORELAY_ENABLE_ANCHOR = 'false'
bun run dev
```

Open `http://localhost:3000/app`, not the synthetic fixture ports and not the JSON status at `/`.
The existing callback is configured for `http://localhost:3000/callback`; this setup did not change WorkOS dashboard configuration.
Frontend edits hot-reload locally and continue using the selected cloud backend.
Do not run `bun run convex:local`, which changes the backend selection.
No ongoing Convex sync watcher was started; future backend edits require a reviewed development sync rather than being installed automatically by the frontend server.

## Real two-user acceptance matrix

Use a normal browser profile for real identity A and a private window or separate profile for a different real identity B.
Sign in interactively through WorkOS and keep passwords, codes, cookies, access tokens and personal account details out of chat, screenshots and logs.
The operator should confirm that these are two different accounts, not just two windows sharing one identity.
Use newly named isolated development teams and non-sensitive test text rather than changing an existing team's access or reports.

Record each result as passed, failed or not run; never promote a mock regression to a live-service result.

| Check | Required real-session observation | Current result |
| --- | --- | --- |
| Second-account sign-in | A different real WorkOS account can complete sign-in to the development app. | Passed, operator-confirmed on 2026-12-30; not an automated capture |
| Real membership reads | Both accounts load their actual database-backed memberships without an unavailable state. | Passed at UI scope, operator-confirmed on 2026-12-30 in both real profiles |
| Team creation and ID | A explicitly creates an isolated team, receives owner access and can select/copy its complete ID. | Passed, operator-confirmed team creation, owner form and complete ID access |
| Nonmember isolation | Before membership is granted, B cannot discover or read A's team data, including through an explicitly authorized negative request. | UI non-discovery passed in both directions; direct authenticated backend denied read not run |
| Invitation joining | A issues a viewer invitation, B explicitly reviews the real team/role and confirms, and both see the same new membership. | Passed, operator-confirmed explicit Viewer joining and matching membership in both profiles |
| Owner-only access | A changes B's role; B cannot create/revoke invitations or manage access as a viewer/developer/admin. | Owner positive changes and nonowner UI restrictions passed; direct nonowner backend write denial not run |
| Viewer denial | B as viewer can read the shared team but has no report/target/approval writes; a separately controlled denied request verifies the backend, not only hidden buttons. | Read-only UI passed; direct authenticated viewer backend write denial not run |
| Reactive role changes | A changes B's role and B's visible role/controls update without retaining obsolete drafts or permissions. | Passed, operator-confirmed Viewer to Developer to Admin to Viewer without reload or stale controls/forms |
| Report and plan persistence | An authorized member saves harmless test text and requests an immutable plan against an actually owned/authorized registered HTTPS origin. | Not run |
| Independent approval | The requester cannot approve their own run; the other current admin/owner explicitly reviews and approves it. | Not run |
| Runs and timeline | Both authorized sessions see the same recorded request/approval transitions, with no invented assertion result. | Not run |
| Revocation and cross-team denial | Removing B hides old team data and future reads/writes fail; B's separate team never leaks into A's reads. | Reactive removal/reload cleanup and unrelated-team UI non-discovery passed; direct authenticated backend denied reads/writes not run |
| Revoked and replayed invitations | A revokes an unused link, and a consumed link cannot rejoin B after removal; membership stays unchanged. | Passed for explicit live inspection refusal and no rejoin after removal, operator-confirmed for both consumed and revoked links; no forced direct acceptance request |
| Expired invitation | A real unused invitation is refused after its server-enforced 24-hour deadline without clock or database manipulation. | Not run; requires natural expiry |
| Sign-out | Signing out hides team data and protected routes refuse anonymous requests. | Passed, operator-confirmed B sign-out hides content and revisiting `/app` requires sign-in; automated anonymous denial also passed |

Known WorkOS IDs may still be entered privately through the separate owner-only Add member path; do not paste them into the public build log.
The new locally implemented path is Access settings > Team invitations, then a focused `/join` recipient review; sign-in alone still does not add a membership.
Invitation backend installation and the real UI checkpoints above are verified at their stated scopes, but direct authenticated backend denial and actual natural-expiry checks remain incomplete; Leave team and strict empty-team closure are locally implemented and await separate installation and real-user checks.
An HTTPS-shaped URL is not proof of permission to test it, so obtain the authorized origin from the operator before registering a target.
Target registration and approval are metadata changes, not permission to contact the target or execute a browser.
Keep workers disabled when a run becomes queued and explicitly cancel isolated queued requests after inspection so they cannot be claimed in a later execution session.
There is no general team/report deletion flow; keep the small isolated records clearly labeled as development data and use only supported owner/admin controls for cleanup.
Ambiguous writes must be reconciled by inspecting current records, not replayed automatically.

## Membership-only two-session walkthrough

The separately approved invitation installation prerequisite is satisfied, and the operator subsequently confirmed the real UI checkpoints in the matrix above; this procedure is retained for reproducibility, not a claim that every backend negative check or natural-expiry step was executed.
Use the real app at `http://localhost:3000/app`, never the synthetic fixture, with identity A in one profile and distinct identity B in another.
Keep both profiles open to observe reactive updates; use only isolated development teams and exchange invitation links privately, never in chat, screenshots, HAR files or exported console/network logs.
An invitation is a bearer grant usable by its first signed-in recipient, not an email-address-bound invitation; issue viewer links unless deliberately reviewing another role.

1. Confirm each profile shows its real membership list without an unavailable message; A explicitly creates one isolated team and verifies owner role and complete copyable team ID, while B creates a different isolated team for the reverse-isolation check.
2. Before joining, confirm B cannot discover A's team and A cannot discover B's separate team; record this as UI non-discovery only until a session-bound backend denied read is also observed.
3. In A's team, open Access settings > Team invitations, leave Viewer selected, read the consequence, check the initially unchecked authorization and choose Create invitation link; copy it once through a trusted private channel.
4. Open that link in B's profile; if signed out, sign in normally and reopen the original private link, since the secret is intentionally removed rather than carried through sign-in; no membership should change merely by opening it.
5. B chooses Review invitation, checks the exact team, complete ID, viewer role and deadline, then attests, chooses Join this team and confirms; record the success only when B can open the real workspace and both profiles show B as viewer.
6. As viewer, B should see read-only Access settings with no Add member or invitation management controls and no report/target/approval write actions; do not register a target or create a report/run to populate the screen.
7. A reviews and confirms B's role changes through developer, admin and back to viewer; B's account role and permissions should react without retaining obsolete forms or membership-management controls, since admin is still not owner.
8. With B viewing the shared team, A reviews and confirms Remove access for B; B's selected team/data should disappear reactively, and reloading should not restore them; verify A still cannot see B's unrelated team.
9. After removal, B reopens the already consumed link and explicitly chooses Review invitation; it must be refused and must not recreate membership, distinguishing replay denial from merely detecting an already-existing member.
10. A creates a fresh viewer link, shares it privately, then revokes that unused link with confirmation before B accepts; B's explicit review must fail and neither profile should show a new membership.
11. For natural-expiry evidence, A creates one final unused viewer invitation and notes only its displayed deadline privately; after the actual 24-hour deadline B reopens/reviews it and confirms refusal, without changing system clocks, shortening the production lifetime or patching database rows; leave this result Not run until observed.
12. Reconcile any uncertain response from current real records rather than resubmitting; revoke other unused links, leave the isolated audit records intact, then sign B out and confirm old team content is hidden and protected routes refuse anonymous access.

UI non-discovery and hidden controls do not by themselves prove backend cross-team or viewer denial.
The current app has no general-purpose authenticated negative-test console; do not use a Convex dashboard identity override, exported JWT, copied authorization header, admin credential, synthetic identity or new public debug endpoint to fill that evidence gap.
Backend negative checks must use a separately reviewed session-bound mechanism in each real profile, preserving the server-held WorkOS credential and reporting only sanitized outcomes; until that mechanism is approved and executed, keep owner-only write denial, viewer write denial, cross-team reads and post-removal read/write denial marked backend-unverified.
No owned/authorized public HTTPS origin has been supplied, so report/plan persistence, independent run approval, execution and completed-run evidence remain Not run, outside this membership-only walkthrough.

Report outcomes using only labels such as `A owner: pass`, `B viewer join: pass/fail`, `reactive role: pass/fail`, `removal/replay: pass/fail`, `unused-link revocation: pass/fail`, `expiry: not run`, and `backend negative checks: not run` until actual execution exists.
Do not include account names/IDs, team records, invitation codes, passwords, cookies or tokens in the report.

### Observed operator checkpoints on 2026-12-30

The operator explicitly confirmed five checkpoints: real owner invitation form availability, successful viewer joining with UI non-discovery, read-only/reactive role controls, removal/replay/revocation refusal and complete-ID/sign-out behavior.
Both real identities were used interactively in separate profiles; no identity override, token export or mock substitution was used for these reported observations, and no real-session screenshots or network logs were requested.
This is live operator-observed evidence rather than an automated browser capture or independent security assessment.
Natural-expiry denial remains Not run because no unused invitation was observed after its actual 24-hour deadline; the walkthrough did not ask for a clock change or database patch, and does not claim an expiry-test invitation was created.
Direct authenticated role/isolation denied requests also remain Not run because no reviewed session-bound negative-check mechanism is available; UI restrictions and the separately verified anonymous denial are not substitutes.

## Deferred evidence and execution checks

No completed live run, passing verification result or stored proposal may be fabricated to populate the interface.
Private artifact upload/view/redaction/sharing, proposal review and completed verification comparisons need their own valid run context and approved records/files after the role/isolation gate.
No real artifact was uploaded or delivered during the cloud sync.
Authenticated worker pairing remains a separate pairing-only approval under `WORKER-PAIRING-TESTING.md`, without redemption, claims or Anchor.
Cloud execution still needs an authorized reachable public HTTPS target, independently approved plan and separately confirmed execution scope.

## Validation evidence

- Before sync: `bun run check` passed lint, both TypeScript projects and 260 unit/Convex mock tests; `bun run build` passed; all 161 Chrome browser/HTTP tests passed with two workers on separate synthetic fixture port 3113.
- After analyzed code generation: `bun run check` again passed all 260 tests and `bun run build` passed again.
- Cloud checks: existing development selection/app URL matched, backend WorkOS client ID matched without changes, one-shot sync passed, all 15 checked function identifiers were present, and anonymous membership access was denied.
- Local real-app HTTP checks: `/api/health` and `/` returned 200, while anonymous `/app` and `/api/workspace` returned 307 without disclosing redirect credentials or response data.
- Invitation continuation on 2026-12-30: focused ESLint no longer reproduces the reported hook-state finding with rules still enabled; full `bun run check` passed lint, both TypeScript projects and 273 tests, and `bun run build` passed; 52 focused invitation/workspace/settings/foundation Chrome browser/HTTP tests passed with two workers, then all five local pipeline tests passed sequentially with installed Chrome.
- The handing-off session separately reported its completed full 173-test Chrome browser suite; the continuation preserved that source and made no application edits, live invitation/member mutation, token export or paid call.
- After the separately approved invitation sync and analyzed code generation, `bun run check` again passed all 273 tests and `bun run build` passed; cloud metadata confirmed all five invitation functions, and anonymous membership/invitation inspection were denied, without establishing authenticated acceptance or role/isolation outcomes.
- Subsequent real-account evidence is the operator's five explicit checkpoint confirmations summarized above, separate from automated installation checks and synthetic browser/pipeline tests; no target/run/storage/Anchor result is implied.
- Local-only P2 takeover on 2026-12-30: preserved the existing self-departure mutation/UI and invitation/join source, added four owner-demotion/removal concurrency regressions and synthetic team-data/artifact/history preservation coverage, and passed check with lint, both TypeScript projects and 287 tests, production build, 81 focused Chrome leave/invitation/settings/workspace/foundation browser/HTTP tests and then five Chrome pipeline scenarios sequentially. These results do not install `teams.leave` or verify a real departure; the invitation installation baseline remains 41 functions, with additional sync and real membership changes requiring separate explicit approval.

Browser regressions include Verification request/comparison states and both-theme responsive captures, but still use synthetic/mock transport.
No UI source was redesigned in this integration step, and no new live-account or independent visual-review result is claimed.
`TODO.md` tracks the incomplete live checks separately from this completed backend installation.
