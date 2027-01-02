# Automatic execution after independent approval

The local dispatcher automatically takes independently approved plans from the selected team's queue while its explicit execution allowance is valid.
An operator starts and pairs it once; approving a plan afterward does not require another worker command or a visitor keeping Factory open.
The application never starts a resident worker at boot.
Convex remains the authority for identity, current membership, immutable approvals, claims, spending admission, progress and outcomes.

## Operator contract

After separately authorizing paid execution and installing the backend changes, use `bun run factory:dispatch --execute --max-runs 2` for an allowance of at most two claims.
The CLI requires the same explicit local broker, loopback origin, Anchor key and paid-execution opt-ins as `factory:once`; this implementation does not change environment values or enable those gates.
The operator compares the public phrase in the signed-in Worker pairing screen, reviews the exact session allowance and explicitly selects a developer-or-higher team.
The allowance cannot be combined with an exact run ID, changed by browser approval or widened during redemption.
`factory:once --execute --run-id RUN_ID` remains the separate exact-run handoff.

An allowance permits one to five paid-session attempts, consumes one slot atomically when a run is claimed, and never refunds a failed or uncertain attempt.
Each Anchor session retains the existing three-minute provider maximum; the browser execution and cleanup budgets remain bounded.
Access expires no later than ten minutes after browser approval or the verified session token deadline minus its safety margin, with no renewal or refresh credential.
The CLI stops taking work when too little access time remains to finish another bounded run.
Session count and duration supplement the shared server-enforced monetary admission in `runs.claimNext`; missing or expired reviewed pricing fails closed.
These are application admission limits, not a provider invoice or an infrastructure network sandbox.

## Persistent state and authorization

`dispatch.register` stores a non-secret worker reference, exact creator membership ID, subject, team, deadline and claim allowance.
Every public worker mutation rechecks identity and the current database membership; leaving and rejoining cannot resurrect a registration tied to the former membership.
Heartbeat and progress writes do not extend access or a run lease.
Registration is bounded to twenty per team in a ten-minute window; Factory reads only the newest twenty registrations.
Retained registrations block the existing strict empty-team deletion operation.

The broker forwards a fixed registration, heartbeat, progress and stop API under the original server-held user token.
CLI requests cannot supply an actor, worker reference, team override, function name or run override after pairing.
Only one claim is in flight per capability, and a second run is available only after confirmed terminal recording of the first.
The atomic run claim rechecks independent approval freshness, current approver authority, enabled target and plan context, team concurrency, rolling quota and spending admission before reserving both run and worker budget.
The current oldest-twenty candidate window is unchanged.

## Availability and progress

Idle polling occurs every five seconds after a confirmed empty claim.
Heartbeat writes occur every ten seconds; Factory labels a heartbeat at least forty-five seconds old as stale and computes access expiry locally without pretending that clock passage is a backend transition.
Reported presence does not guarantee an eligible plan, pricing, quota or browser connection.
An unavailable worker never releases its active run.

The durable stages are claimed, validating approved plan, executing browser plan, cleaning up browser session and recording outcome.
Stages advance in order and append audit events transactionally; the UI shows the last reported stage and its timestamp without a fabricated percentage or browser-step result.
Run details retain those stages in their recorded lifecycle timeline.
The browser runner reports cleanup before its cleanup attempt, and a failed progress write cannot skip browser transport or vendor cleanup.
Terminal outcome recording and the worker's active-run transition share a Convex mutation.
A completed mismatch remains completed with failed assertions; execution and cleanup failures remain distinct.

## Uncertainty and recovery

Network errors, lost responses and rejected writes stop dispatch instead of being treated as empty work.
A lost claim cannot cause another claim or browser execution; a lost completion cannot trigger failure reporting or replay.
Failure, heartbeat loss, access expiry, stop or process restart never automatically requeues an interrupted browser run or resets a consumed allowance.
Graceful CLI shutdown attempts a bounded worker stop and local capability revocation, while stale heartbeat and access deadlines remain the backstop if those requests are unconfirmed.
Local broker restart invalidates in-memory credentials and cannot resume the former allowance.
Session creation/cleanup reconciliation uses the separate recovery contract and never authorizes repeating browser actions.

## Validation and release boundary

`tests/convex/dispatch.test.ts` exercises authorization, recreated membership rejection, bounded allowance, stage ordering and active-run preservation.
`tests/unit/worker-dispatch.test.ts` covers capability scope, polling, registration, uncertain writes, concurrent reservations, session-journal reset and heartbeat failure during completion.
`tests/unit/dispatch-transport.test.ts` connects the real CLI client and fixed HTTP/broker boundary without network, rejects allowance changes and malformed write acknowledgments, and preserves the explicit server execution gate.
The automatic-dispatch case in `tests/pipeline/local-factory.test.ts` connects a real registered deterministic workflow, synthetic independently approved Convex records and real local Chrome assertions without a vendor call.
Factory and pairing browser fixtures test the reported states and explicit allowance disclosure with synthetic data.
These checks do not establish real WorkOS pairing, installed backend behavior, a hosted execution identity or a paid stored-workflow reproduction.
Installation, live account/run mutations, paid browser sessions and deployment require their separate explicit approvals.

### Installed development contracts, 2027-01-02

The operator-approved full development sync completed at 09:08 UTC, including the reviewed dispatch contracts and screenshot-cleanup schedules; environment files remained unchanged.
Read-only metadata at 10:16 UTC confirmed all 100 source-defined named functions and three HTTP routes on the frontend-matched backend, with no missing identifiers and public `dispatch:overview` installed.
Post-sync check passed lint, both TypeScript projects and all 1,400 tests across 87 files, followed by a successful production build.
This resolves the missing dispatch contracts diagnosed below; authenticated availability, real pairing and execution remain separate acceptance items, and no worker or paid browser was started.
See `CLOUD-DEVELOPMENT.md` for the successful sync receipt and verification boundaries.

### Historical worker availability retry, 2027-01-02

The reported Factory message is the error state for the membership-scoped `dispatch.overview` subscription in `src/components/workspace/connected-factory.tsx`, rendered by `factory-execution.tsx`.
A fresh read-only metadata check confirmed that the selected development backend matches the frontend configuration and exposes 55 functions, with all five dispatch functions absent: `dispatch:overview`, `dispatch:register`, `dispatch:heartbeat`, `dispatch:progress` and `dispatch:stop`.
This confirms a missing backend contract; a reload or frontend build cannot install it, and the UI must continue to withhold worker records rather than infer that no workers exist.

The current full-checkout candidate defines 100 query/mutation/action functions, including 45 identifiers absent from the installed metadata, with no installed identifiers absent from source.
The additions span artifact delivery (6), capture (8), dispatch (5), screenshot retention (2), recovery (7), replay video (13), report management (2), and run execution/spending (2).
The source fingerprint across `convex/` and `src/lib/domain/` is `b52a4cad855a048f928ff40cfd005499669690a2f1842f517b25909b45a35fc9`; the ignored `artifacts/report-rollout-inventory.json` records the complete identifier inventory.
A full sync also changes existing function implementations, schema/indexes and HTTP routes, and installs both 15-minute screenshot-retention crons in `convex/crons.ts`, which can physically delete eligible stored files.
This is an identifier inventory, not a deployed-body/schema comparison or compatibility verification; explicit installation approval must cover the actual rollout and scheduled deletion effects before a sync.
No backend sync, application mutation, worker start or paid execution occurred; the initial restricted metadata attempt returned no verification, and the network-authorized read succeeded without printing configuration, credentials or application records.
Next action: obtain approval for the documented development rollout, run required local validation before installation, confirm installed dispatch contracts, then separately verify authenticated availability without starting execution.

On 2027-01-01, this slice passed the final shared `bun run check` with clean lint, both TypeScript projects and all 1,303 tests across 83 files, followed by a successful production build.
All 62 Factory/pairing Chrome regressions passed; the additional run-details/handoff window passed 47 of 48 cases and its remaining 320px pending gate-read assertion passed in one isolated rerun without changing the product deadline.
The focused automatic-dispatch pipeline passed sequentially with zero Node fetch calls and loopback-only recorded application requests; an earlier concurrent run passed its body but timed out during teardown, and is not counted as a passing suite.
Initial concurrent source/build and sandbox restrictions were resolved or isolated before these scoped final results; no all-application browser-suite or live-service verification is implied.

Pre-commit review reproduced and fixed a late-claim race after a concurrent heartbeat failure, with explicit null and claimed-run regressions.
This commit adds dispatch and shared spending safeguards while preserving the independently committed recovery, recorded-summary and artifact-delivery integrations; pending video, retention and unrelated interface changes remain excluded.
Pre-commit evidence on 2027-01-01: two regressions first reproduced a late claim resetting uncertainty after heartbeat failure, then passed after the broker fix. The isolated dispatch/spending/recovery snapshot passed clean lint, both TypeScript projects, all 1,186 tests across 74 files, the production build, all 11 local Chrome pipeline cases and all 110 Factory/pairing/Run details/handoff Chrome checks. After preserving independently committed recovery, observation-summary and artifact-delivery work, the final combined candidate passed `bun run check` with all 1,286 tests across 80 files, `bun run build`, all 11 local Chrome pipeline cases and all 48 affected Run details/handoff Chrome checks. The new artifact fixture uses the same synthetic execution-price setup as the existing claim tests; production admission remains fail-closed. A merge-created duplicate method was removed before the clean check. An initial final-pipeline launch omitted the installed Chrome channel; explicitly selecting Chrome resolved startup without changing product deadlines. Earlier shared-tree results remain historical and are not substituted for these isolated checks. Local tests do not establish exhaustive interleaving coverage or live-service acceptance. See `docs/AUTOMATIC-DISPATCH.md`. Backend installation, real authenticated execution and paid-session acceptance remain unchecked; no push, deployment, backend sync, paid call or external report is included in the authorized local commit.
