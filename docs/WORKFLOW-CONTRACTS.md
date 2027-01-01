# Bounded workflow continuation contracts

## Scope and ownership

The deterministic recorded-observation continuation is registered and connected to authenticated Run details through a bounded, read-only server adapter.
The original pure workflow and summary implementation remain in `src/lib/domain/workflow-contracts.ts` and `src/mastra/workflows/recorded-observation.ts`; source authorization/binding, request orchestration, server transport and client disposal are separate trust boundaries.
No new Convex query, mutation, schema, generated binding, durable workflow store or execution authority is introduced by this integration.

Acceptance: strictly bounded terminal-record inputs; exact approved assertion indexes and order; separate mismatch, execution, cleanup and recorded-expiry outcomes; self-consistent output counts; no fabricated verified/applied state; no authorization or credential fields; deterministic local Mastra execution and negative tests; no external side effects.
Definition-of-done validation remains separate from focused test success and must not interrupt another agent's build.

## Why native workflows

The installed Mastra `createStep` and `createWorkflow` APIs already provide schema-bound deterministic steps and sequential composition.
The installed `reference-workflows-step.md` and `reference-workflows-workflow.md` guides support Zod schemas, `then(...).commit()`, explicit input validation and disabling generic restart recovery.
Only application-owned data validation and observation derivation are custom; there is no new queue, lease store, orchestrator, agent, retry mechanism or approval authority.
Both `reproductionWorkflow` and the existing `recordedObservationWorkflow` are registered in `src/mastra/index.ts`, with application logging disabled to keep private inputs and provider diagnostics out of logs.

## Step contracts

| Step | Input | Output | Effects |
| --- | --- | --- | --- |
| Existing `validate-approved-plan` | Existing bounded `planSchema` | `buildPlan`-validated plan | Existing deterministic worker preflight only |
| New `validate-recorded-run` | `recordedRunInputSchema` | The same parsed terminal-record value | None |
| New `summarize-recorded-observations` | The validated terminal-record value | `recordedObservationSummarySchema` | None |

The two observation steps form the registered `recordedObservationWorkflow`, invoked only after an authenticated request validates existing Convex records.
There is no generic Mastra HTTP API, completion callback, schedule, browser action, Convex write or new storage adapter in this workflow.
Both registered workflows set `validateInputs: true` and `autoRestartActiveRuns: false`, preventing generic boot recovery from becoming execution policy.
Pure local re-evaluation is not permission to replay a browser action or an ambiguous Convex mutation.

### Terminal-record input, version 1

Completed input contains exactly `version`, `status: "completed"`, `plan` and `result`.
Failed input contains exactly `version`, `status: "failed"`, `plan` and `failureCode`, where the code is `execution_failed`, `cleanup_failed` or the separately recorded `lease_expired` state.
A failed input cannot carry result booleans, and a completed input cannot carry a failure code.
Pending, queued, running, cancelled and invented verified statuses are rejected rather than interpreted as terminal evidence.

The plan reuses the existing 1-to-12-action, stable-selector, bounded-text, public-HTTPS-origin and safe-path validators, with at least one assertion.
Completed results reuse `validateResult`: every approved assertion must appear once, in its original action order, using zero-based action indexes rather than renumbering assertions.
No IDs, subjects, roles, approval flags, leases, capabilities, connection URLs, screenshot bytes, repository files, model instructions or operation names are accepted as extra fields.
The input's terminal status is supplied data, not independently authenticated execution evidence.
The workflow never looks up a team, contacts the target or checks ownership of an origin.

### Observation summary output, version 1

Every summary has `version: 1`, `source: "recorded_observations"` and the supplied terminal lifecycle category.
A completed summary returns only ordered `{ step, passed }` assertions, `assertionCount`, `passedCount`, `failedCount` and either `assertions_passed` or `assertion_mismatch`.
The output validator rejects contradictory counts/classification and duplicate or decreasing action indexes.
A failed summary returns its distinct recorded failure category and `assertions: null`, not an empty all-passing result or partial assertion claims.
Plan origin/path, selectors, expected text and other source content are not copied into the output.
Counts and booleans are derived through the existing observation semantics, with no model, DOM text inference or mutation of the supplied value.
The output has no verified-fix, applied-patch, approval, membership, worker capability or persistence receipt field.
An output schema alone cannot bind assertions to an omitted plan, so any future consumer must use the complete validated workflow result and authorized source snapshot rather than accept an arbitrary summary as evidence.

## Convex remains authoritative

The authenticated application caller obtains its source through current database membership checks and validates team/run/report/target consistency before sending minimal recorded data to the workflow.
Workflow validation does not perform or replace those checks and is not exposed as a general public team-data endpoint.
If a later slice persists a derived value, its Convex mutation must recheck current identity, membership, applicable role, terminal source state and exact reviewed source snapshot at write time.
Never treat schema validity, Mastra run status, request-context values, a stored runtime snapshot or `source: "recorded_observations"` as application authorization or cryptographic attestation.
No persistent run transition, audit, evidence upload/share, proposal creation/review or verification request is part of this slice.
Do not log input payloads or unsanitized Mastra/Zod errors; validation of this application integration uses synthetic records only.

## Authenticated application boundary

`GET /api/workspace/observation?teamId=...&runId=...` accepts only one bounded team ID and one exact run ID, rejecting extra authority fields, duplicate parameters, unsupported methods and cross-site browser requests.
`src/lib/integrations/observation-server.ts` is marked `server-only` and authenticates the WorkOS session through the existing JWT verifier, using a fresh `ConvexHttpClient` with the user's bearer token, disabled logging, no redirects, no cache and a request abort signal for each read round.
The only allowed operations are the existing `runs.inspect`, `runs.get` and `teams.members` queries, each with current identity/database membership enforcement; the read surface works for viewers and uses no deploy/admin credential or client role claim.
Inspection supplies the atomic authorized report/target/plan join; a null join is rejected, and the independently read raw run must match the requested team/run, exact validated plan, lifecycle, assertion booleans, attribution and recorded times.
The raw record also binds report/target IDs privately and rejects a completed record carrying a failure code or a failed record carrying assertion results, rather than repairing contradictory storage.
Current membership binds to its database ID, creation time, team, subject and role, so removing and replacing a membership cannot reuse the original authorization snapshot.
The bounded roster read can omit a member beyond its existing 100-row window; the summary then fails closed without changing the run or widening the query.

`src/lib/factory/observation-request.ts` enforces an eight-second deadline across authentication, reads, workflow processing and revalidation, including providers that ignore cancellation.
Only `{ version, status, plan, result }` or `{ version, status, plan, failureCode }` reaches Mastra; report text, record IDs, people, roles, approvals, capabilities, artifacts and repository data stay outside the workflow.
A frozen independent input remains the comparison baseline; the application validates the returned schema, lifecycle/failure category and every approved assertion index/boolean, then checks the current session and repeats the authorized read round before returning.
Source, role, membership identity or session drift, revoked access, unsupported/nonterminal records, exceptions, malformed output, timeout and disconnect all produce the fixed `{ state: "unavailable" }` response without provider diagnostics.
Read rounds are independently authorized HTTP queries, not one cross-request database transaction; equality checks refuse observed drift, and no design can promise immediate global revocation after the final successful read.
The exact bounded JSON inspection and raw-record source keys are value-comparison mechanisms, not capabilities, signatures or attestations, and contain only data already available through authorized inspection and exact-run reads.
The raw-record key includes report/target IDs, so changing a relationship to a record with identical visible text still disposes the old summary; each key and the private combined source are capped at 24,000 characters.

Run details retains its existing recorded outcome and assertion rows and adds only a supporting derived summary sentence through `renderObservation`, without a visual redesign.
The client validates the response against its current reactive inspection, exact-run record and membership roster, bounds reading to 64,000 bytes and ten seconds, and cancels/withholds old state on record, relationship, roster, role, team, query, session, account or connection changes.
The existing workspace boundaries unmount private content on account/session/connection loss; a replacement membership, roster denial/loading or changed inspection remounts the request context rather than restoring an old response.
There is no polling, automatic error retry, shared tenant summary cache, new persisted state, outcome rewrite, browser replay, claim, terminal write or notification from summary processing.
`src/mastra/invoke.ts` shares local run creation/status/cancellation handling with both CLI preflight callers while retaining independent unchanged-plan checks and the worker's own validation, admission and execution deadlines.

## Later steps, deliberately not enabled

| Candidate continuation | Required input boundary | Permitted output | Separate gate |
| --- | --- | --- | --- |
| Build proposal context | Authorized completed run/report/target snapshot plus an explicitly scoped read-only repository snapshot at a full base revision | Bounded inert context with repository provenance, not live repository access | Approved repository data scope, path/file/byte limits and safe snapshot implementation |
| Generate a proposal | That frozen context plus an explicitly selected provider/model and enforced budget | Untrusted structured candidate text, never an executable command or accepted proposal | Separate model opt-in, data-sharing approval, budgets and prompt-safety handling |
| Validate candidate text | Candidate plus the exact authorized source/base snapshot and approved file set | Rejected candidate or inert review artifact | Path/size/diff constraints and negative tests; existing `validProposalText` is not a patch-applicability or path validator |
| Store an inert proposal | Exact validated artifact and current authenticated Convex context | A separately authorized pending-review record | Current backend authorization and atomic audit; never application, approval inheritance or automatic review |

These are deferred interface requirements, not implemented generation, repository isolation or storage integration.
The future proposal-context boundary must carry an authenticated frozen source reference `{ teamId, reportId, runId, sourceSnapshot }` and a separately approved repository reference `{ fullBaseRevision, allowedPaths, boundedReadOnlyFiles }`, with explicit file/count/byte limits and provenance before any model step receives data.
The present summary DTO supplies neither repository access nor permission to populate that future interface; storage, generation, model/provider selection, budgets and data-sharing approval remain separate work.
Do not check off those later TODOs from the new observation workflow tests.

## Original contract-only validation, historical

Focused commands do not start Next.js, browser fixtures, an execution worker or a backend watcher:

```powershell
bun run test tests/unit/workflow-contracts.test.ts tests/unit/recorded-observation-workflow.test.ts
bunx eslint src/lib/domain/workflow-contracts.ts src/mastra/workflows/recorded-observation.ts tests/unit/workflow-contracts.test.ts tests/unit/recorded-observation-workflow.test.ts
bunx tsc --noEmit --incremental false
```

The nonincremental TypeScript command avoids writing the shared `.tsbuildinfo` file; if active Next type generation makes a whole-project result unstable, report the limitation rather than modify or remove another agent's output.
Run the required full `bun run check` and `bun run build` only with coordinated validation ownership, or in a separately approved isolated snapshot; do not start competing builds, remove `.next/lock` or stop another process.
The original contract-only slice did not change browser behavior and did not require a new browser fixture or browser test run.
Its tests covered exact assertion alignment, bounds, unknown/authority field rejection, contradictory states, failure classification, output consistency, no input mutation, omission of source text, real two-step Mastra execution, a fetch tripwire and the then-unchanged application registration.
Actual outcomes and any remaining shared-validation blocker belong in this slice's `TODO.md` evidence, not an assumed success claim.

### Outcomes on 2026-12-30

- All 18 new contract/workflow tests passed, including an actual two-step local Mastra run with zero fetch calls.
- The expanded compatibility run passed 29 tests across both new files, `tests/unit/run-inspection.test.ts` and the unchanged `tests/unit/workflow.test.ts`.
- Focused ESLint passed for both new source files and both new test files.
- Application TypeScript passed with `bunx tsc --noEmit --incremental false`; Convex TypeScript passed separately with `bunx tsc --project convex/tsconfig.json --noEmit --incremental false`.
- The initial tests-first run failed because the new contract module did not exist yet; no existing production function or authorization check was weakened to make the tests pass.

The initial isolated slice deferred full check/build while another agent worked on Delete team; it made no shared build, browser, pipeline, backend or registration change.
The later approved no-spend local-test continuation closed that validation gate: `bun run check` passed lint, both TypeScript projects and all 372 tests across 33 files, and `bun run build` passed.
`tests/unit/workflow.test.ts` now exercises the registered preflight's unchanged approved output, actual validation-step rejection for unsafe origins/paths and input-schema rejection for selectors/extra authority fields under a fetch tripwire; together with the two observation files all 23 focused tests pass.
That continuation changed the loopback pipeline to invoke the registered deterministic preflight rather than substituting `buildPlan`; at that time the recorded-observation continuation remained deliberately unregistered and disconnected from application/worker operations.
The continuation also passed all 239 existing Chrome browser/HTTP regressions with two workers, followed sequentially by all seven pipeline scenarios with zero Node fetch calls and loopback-only recorded application requests.
The local contract-definition TODO is complete, not repository/model/proposal integration, authenticated source validation, storage persistence, cloud sync or live-service verification.


## Application integration validation on 2027-01-01

The authorization-denial tests were added and run before the request handler existed; the first run failed on its missing module rather than weakening existing access checks.
The final focused run passed 106 tests across seven files, including the actual Next.js route, server-only adapter, registered multi-step Mastra workflow and real public Convex authorization functions with synthetic records and a zero-fetch tripwire.
Coverage includes passing/mismatched assertions, distinct execution/cleanup/recorded-expiry failures, anonymous/foreign-team/removed-member denial, exact raw and inspected snapshots, same-text relationship drift, replaced memberships, session drift, unsupported lifecycle states, contradictory data, malformed/misbound output, mutation of workflow input, deadlines, cancellation and late completion.
Actual application-path workflow errors and false all-passing output leave all stored runs, events and notifications unchanged; repeated successful reads also leave those records unchanged.
The final shared-workspace `bun run check` passed lint, both TypeScript projects and all 1,379 tests across 86 files, after earlier concurrent worker/video/retention failures had been resolved; the production build passed with the authenticated observation route.
The no-spend local Chrome pipeline passed all 11 scenarios, including existing worker/dispatcher compatibility, with the suite's zero-fetch and loopback-only request assertions intact.
The final combined Chrome run passed all 24 observation cases and 95 of 96 total cases; the remaining existing notification layout case timed out during fixture navigation and then passed alone in 8.4 seconds with its unchanged deadline.
Every selected case has passing evidence across those runs; no single clean 96-case run is claimed, and earlier passing runs covered 92 combined cases and all 22 then-current observation cases before raw-record binding was added.
The sandboxed browser startup timed out before fixtures became reachable; the authorized reruns used installed Chrome and test-only loopback servers outside that process sandbox.
Validation also kept the existing worker-artifact fixture inside ignored workspace artifacts, scoped the replay-video scheduling assertion to its own two expiry jobs and narrowed two recording-fixture literals, preserving production worker/dispatcher behavior.
No live sign-in, backend installation, selected-backend request, model/provider call, paid browser, repository snapshot, generated proposal, durable workflow store, deployment, external report, commit or push was performed for this task.
Live authenticated-summary acceptance and hosted verification remain unperformed, and the existing roster/key/response bounds and final-read revocation limit remain deliberate constraints.

### Authorized local commit review

Pre-commit review: the isolated Mastra candidate excluded pending dispatcher, spending, retention, recording, artifact-delivery and interface changes; it passed lint, both TypeScript projects, all 1,135 tests across 71 files and the production build on baseline `5b05913`, plus all 39 observation/Run details Chrome cases on dedicated synthetic fixture port 3151. After recovery was independently committed as `2c9838b`, the candidate preserved that commit and passed the full check with 1,186 tests across 74 files and the production build. Existing dependencies were reused without installation or environment-file copies. The initial candidate browser startup lacked fixture CSS, and the next attempt found the shared pipeline port occupied; supplying installed CSS and using a dedicated fixture-only configuration resolved test setup without changing product deadlines. These tests cover the requested bounded local cases, not every possible interleaving or live/hosted behavior. The operator explicitly authorized this local Mastra commit; pending work remains outside it, session-capture hooks are excluded, and no push or deployment is authorized.
