# Run details and recorded audit timeline

This is a read-only selected-team workspace feature.
It does not approve, cancel, expire, claim, retry or execute a run, and it does not deliver screenshots.
Local synthetic and Convex mock tests are separate from real authenticated verification.

## Open the feature

1. Sign in to the local `/app` workspace and explicitly select your team.
2. Choose Runs in the navigation.
3. Choose a lifecycle state using Run status: Awaiting approval, Queued, Running, Completed, Failed or Cancelled.
4. Choose Inspect run for a visible record.
5. Use Back to runs to return to the same lifecycle filter without changing any records.

All current team members, including viewers, can read this surface under Convex's database-backed authorization.
Only the selected team's records are queried, and detail reads authorize the requested team before looking up the run.
Supplying a run ID from another team does not expose that run or its related context.

## Development backend installation is a separate gate

This slice adds the read-only `runs.history` and `runs.inspect` functions and the `events.by_team_entity_at` index on `teamId`, `entityId` and `at`.
The schema change adds an index, not a public artifact store, mutation, scheduler, or new execution permission.
The index reads one run's events directly instead of filtering a recent team-wide event window that can be crowded out by unrelated activity.

These changes were installed on the existing selected cloud development backend by the approved 2026-12-30 one-shot sync.
Function metadata confirmed both queries are installed; real two-user inspection still needs execution evidence under [CLOUD-DEVELOPMENT.md](CLOUD-DEVELOPMENT.md).
If functions or the index are missing, the UI shows Run inspection unavailable and hides cached data; reloading the frontend does not install backend functions or indexes.
Do not run a production deployment or change deployment selection to work around that state.

## Read the two different kinds of status

Lifecycle and observation are separate:

| Observation | What it means | What it does not prove |
| --- | --- | --- |
| No assertion result recorded | No completed assertion set is advertised for this lifecycle state. | That execution did or did not reach a particular browser action. |
| Assertions passed | Every stored approved assertion has a valid ordered match result and all are true. | A verified fix, an independently approved verification run, or a trusted-runner attestation. |
| Assertion mismatch | A valid completed observation contains one or more false matches. | An infrastructure failure or automatic permission to retry. |
| Execution failed | The worker recorded `execution_failed`. | A complete assertion result or successful cleanup. |
| Cleanup failed | The worker recorded `cleanup_failed`. | That the remote session is gone or another run is safe. |
| Lease expired (recorded) | A persisted failed-state transition recorded `lease_expired`. | That an external browser stopped. |
| Observation unavailable | A completed result is missing, malformed, out of alignment, or lacks validated team-consistent plan context, or a failed record lacks a recognized cause. | A passing observation or a reason to reconstruct missing evidence. |

A locally elapsed lease deadline on a Running record is only an advisory warning.
The UI keeps the persisted lifecycle as Running and does not write an expiry event, recover the lease, or retry browser work.
An authorized operator must inspect run and vendor state before separately deciding on an allowed transition.

## Inspect the plan and assertion alignment

Run details lead with the recorded outcome, each unmet expectation's saved step and exact expected text, and a safe next action before identifiers and the lifecycle timeline.
An execution failure, cleanup failure or recorded expiry does not identify a failed expectation or prove a product mismatch.
The separate Private evidence section remains before technical metadata; its existing authorized list determines which separately supplied images the current member can inspect, and opening an image remains explicit.

- Action numbers preserve the stored plan order, with zero-based result indexes displayed as one-based action numbers.
- The stored target origin, relative path, selectors and expected text remain plain data; expected-text whitespace is preserved.
- Each assertion shows Passed, Mismatch or Not recorded only from a complete validated result set.
- A click does not get a fabricated pass badge because the current result format stores assertion booleans, not per-click observations.
- The result does not include observed DOM text, screenshots or a vendor session URL, and the UI does not invent them.
- Invalid or foreign report/target relationships hide joined context, the plan and assertion details rather than leaking another team's data.
- Disabling a target is displayed as its current state and does not erase a valid historical plan or imply that a remote session stopped.

## Result data contract and additional-capture review gate

This presentation uses the existing validated `RunResult` contract in `src/lib/domain/plan.ts` and introduces no new collection or persistent fields.
Each completed result supplies exactly one ordered `{ step, passed }` entry per approved text assertion; `step` is zero-based in storage and one-based in the outcome summary.
The expected text and selector come from the immutable approved plan, never a reconstructed observation.

| Detail | Current source and display |
| --- | --- |
| Failed expectation and step | Validated false match aligned to the approved assertion. |
| Expected text | Literal plan text, including whitespace; never rendered as markup. |
| Observed page text | Not recorded. |
| Individual click result | Not recorded. |
| Execution failure location | Not recorded; a failure code does not identify a browser action. |
| Images in assertion results | Not recorded; separate private evidence can exist and follows its own access and review contract. |

Collecting observed text, per-action outcomes, failure locations or automatic images requires a separate reviewed data-contract proposal before implementation.
That proposal must specify versioned payloads, plan-step alignment, payload limits, trustworthy attribution, consent, sensitive-data exclusions, redaction, tenant authorization, storage access, retention/deletion, failure behavior and compatibility with old results.
It must also distinguish manual evidence from worker capture and preserve independent approval before replay and evidence sharing.
No such additional-capture contract is approved or enabled by this UI change.

## Read-only live history acceptance

With the existing local app running at `http://localhost:3000` against the selected development backend, run `bun run test:live:history`.
The command loads the two default WorkOS test-account pairs from the environment or ignored local environment files and signs in through the normal form in separate temporary Chrome contexts.
It checks up to five existing memberships per account, the installed `needs_attention` result bounds and classification, up to three returned exact-run details per membership, the signed-in filter UI, anonymous denial and a real nonmember denial where the existing memberships permit one.
A nonowner is an authorized reader; the acceptance requires an existing nonowner membership rather than treating owner-only settings as a history-read restriction.
It creates no records, changes no roles, starts no workers and blocks outgoing browser Convex mutations/actions, including incidental profile confirmation.
Credentials and ordinary bearer tokens stay in memory; the command saves no screenshots, traces, sessions or record contents and emits only sanitized counts and pass/failure stages.
The harness reuses the ordinary user token already sent by the signed-in browser to Convex instead of depending on AuthKit's optional eager-auth cookie, compares the two authenticated subjects and rechecks memberships through token-scoped `teams.mine` queries.
HTTP application writes and browser Convex mutations/actions are blocked; AuthKit's session-read server actions remain available for normal browser authentication.
The command uses `bun run` with the existing Node browser runtime because the installed Bun 1.1.12 Windows runtime cannot launch Playwright's Chrome transport.
If the existing accounts do not provide a nonowner membership or a foreign-team boundary, or normal sign-in cannot finish, the live item remains pending without creating test memberships or retrying authentication.

### Verified live history access on 2027-01-01

After the operator corrected the stored test credentials, `bun run test:live:history` passed against the existing local app and its matching development backend.
Two distinct signed-in identities had two and one existing memberships, respectively; three authorized `needs_attention` reads passed, including one nonowner read, alongside one real foreign-team `FORBIDDEN` denial and anonymous `UNAUTHENTICATED` denial.
Both identities opened the signed-in Needs attention filter successfully, and the final acceptance recorded zero attempted application writes.
The returned windows contained no issues, so this establishes installed-filter access, empty-window handling and denial behavior, not an observed mismatch, execution failure, exact-run inspection or a team-wide absence of issues.
No run outcome or membership was created or changed, and no backend sync, worker or paid browser session was started.

## Understand the bounded windows

The list shows at most the newest 50 requests in the selected lifecycle state, ordered by request creation time rather than completion time.
The displayed count is the visible window size, not the total backlog.
An explicit message appears when older records exist, and changing the filter or reloading does not expand that window.

The timeline reads at most the latest 100 entity event records for that team's exact run ID and displays recognized lifecycle events in recorded-time order.
Older records and withheld unrecognized event kinds are explicitly disclosed.
The timeline does not fabricate a request, approval, claim, cleanup success or completion event from run metadata if an audit row is absent.
Unknown or missing timestamps are not a claim that an event happened at the current time.
This is a per-run lifecycle timeline, not a team-wide access or configuration audit screen.

Role or team changes discard the previous inspection selection.
Membership, session, connection and query failures hide obsolete plans, assertions and timeline data.
An inspected run can update lifecycle through the read subscription without being incorrectly dismissed merely because it left the original list filter.

## Try it without real records or execution

Run the local tests:

```powershell
bun run test tests/convex/run-inspection.test.ts tests/unit/run-inspection.test.ts
bun run check
bun run build
$env:REPRORELAY_BROWSER_CHANNEL = 'chrome'
$env:REPRORELAY_UI_FIXTURE_PORT = '3117'
bun run test:browser tests/browser/runs.spec.ts --workers=2
```

The browser test configuration starts local servers on ports 3100, 3101, 3102 and the selected synthetic UI port, with Anchor disabled on its production HTTP servers.
Do not terminate an unfamiliar process to free a port.

For a manual synthetic preview, run the following in a separate terminal on a free port:

```powershell
$env:REPRORELAY_UI_FIXTURE_PORT = '3117'
node tests/fixtures/workspace-server.mjs
```

Open `http://127.0.0.1:3117/?scenario=runs`, open Checkout engineering, then choose Runs.
The fixture uses synthetic memberships and the actual connected Runs component with mocked query transport, not a production authentication bypass.
The separate `?scenario=runs-preview` route is an isolated synthetic component preview for layout inspection.
Use the clearly labeled fixture controls to simulate errors, loading, role/session/connection loss, and a lifecycle change; none of them contact a real backend or execute a worker.
Stop the fixture with Ctrl+C before running tests on the same port.

## Remaining priorities

The immediate live gate remains the real two-user authorization matrix with workers and Anchor disabled, followed by separately approved real authenticated pairing-only verification.
Private-evidence upload/view/mask/review/delete and stored-proposal review are now locally implemented extensions, documented in `PRIVATE-EVIDENCE.md` and `PROPOSAL-REVIEW.md`; running-backend delivery/review verification, automated retention and independently approved verification-run comparison remain unfinished.
The authoritative completion and live-verification states remain in `TODO.md`.
