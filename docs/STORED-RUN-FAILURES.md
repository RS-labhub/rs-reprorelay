# Stored-run failure reporting

The production worker already sends failures through the membership-authorized `runs.fail` mutation.
That mutation records the terminal failure, lifecycle audit and each eligible participant's personal notification in one transaction.
The notification links to the exact stored run through the existing selected-team navigation.
This work adds connected regression evidence for that path without introducing a diagnostic-import endpoint or changing production execution permissions.

## Local acceptance

`tests/pipeline/local-factory.test.ts` uses the production single-run worker, deterministic Mastra validation, actual local Chrome and production Convex functions under `convex-test`.
All identities and records are synthetic, and the existing test-only adapter maps the synthetic stored origin to the loopback fixture.
It never loads live credentials, invokes the Anchor adapter or connects to the cloud database.

- An unapproved or unclaimed request cannot be failed by an anonymous caller, outsider, viewer, requester or would-be worker, and denied attempts produce no failure event or notification.
- A genuinely missing local control causes Playwright's `TimeoutError`; an unrelated navigation or infrastructure error cannot satisfy this regression.
- The requester, approving admin and worker are distinct, while the report author is a fourth identity.
- The independently approved plan and approval remain unchanged when the worker records `execution_failed`, with no fabricated assertion results or failure step.
- Authorized exact-run inspection and Needs attention history identify that same failed run and its requested, approved, claimed and failed audit events.
- The author, requester and approver each receive one private exact-run notification with the recorded failure time; the unrelated worker and viewer receive none.
- Opening details leaves the notification unread, and an explicit personal read change persists across a fresh synthetic identity context without changing another recipient's state.
- Anonymous, foreign-team, cross-recipient and revoked-membership access is denied; a repeated terminal write cannot create another failure event or reset read state.
- A lost failure response before commit leaves the run running with no invented notification, while a response lost after commit preserves the failure and one notification per recipient.
- Neither ambiguous case automatically retries failure reporting, browser execution or the claimed run.

`tests/browser/stored-run-failure.spec.ts` follows the real notification link through the workspace navigation into `ConnectedRuns`, rather than stopping at a placeholder destination.
Its separate synthetic transport checks the exact identifier, failure outcome, missing-result disclosure and recorded timeline, zero implicit writes, denied or foreign details, and cached-data removal after query access is lost.
These browser fixtures validate presentation and navigation, while the pipeline validates the actual local browser-to-Convex transaction path.
They do not establish a live signed-in outcome or cloud delivery.

Validation on 2027-01-01 used an isolated committed-baseline candidate containing only the three test/fixture changes because unrelated implementation was changing concurrently in the shared workspace.
`bun run check --maxWorkers=2 --testTimeout=15000` passed lint, both TypeScript projects and all 922 tests across 60 files, and `bun run build` passed.
All 43 selected Chrome notification/Run checks passed, including the four connected failure-navigation cases and existing both-theme keyboard, contrast and narrow-layout checks.
All nine local pipeline scenarios passed with `bun run test:pipeline --hookTimeout=60000`.
The first shared-workspace check stopped on incomplete concurrent changes; the first isolated check hit three existing five-second timeouts, and the first isolated pipeline passed all assertions but exceeded its browser-cleanup hook deadline.
The passing reruns used two unit-test workers, a 15-second unit-test deadline and a 60-second pipeline hook deadline without weakening assertions or production limits.
An initial sandboxed pipeline attempt could not reach the loopback fixture; the negative regression's explicit `TimeoutError` check rejected that unrelated failure, and the scoped loopback/Chrome run passed.
Sanitized validation and the isolated candidate remain under ignored `artifacts/stored-run-failure-review/`.

Run the pipeline before the browser suite because both configurations own fixture port 3100.

```powershell
$env:REPRORELAY_BROWSER_CHANNEL = 'chrome'
bun run test:pipeline
bun run check
bun run build
bun run test:browser tests/browser/stored-run-failure.spec.ts tests/browser/notifications.spec.ts tests/browser/runs.spec.ts --workers=2
```

## Remaining real-service acceptance

The two earlier direct DocManager diagnostics created no stored run, independent approval, claim or application notification.
Their recording and failed website check remain separate diagnostic evidence and must never be imported as a fabricated approved run.
Both paid allowances are consumed.

Before a real stored-workflow attempt, resolve the rendered-page failure and supported-hook installation described in `DOCMANAGER-ACCEPTANCE.md`, confirm the exact approved target and immutable plan, and verify two distinct current authorized memberships for requesting and independent approval.
Prepare the production-mode local broker and executor, and obtain fresh explicit approval for the paid session and any separately gated backend or target installation.
Normal test-account sign-in uses the existing environment variables inside the local test process without printing credentials or exporting sessions.

Only actual execution may supply the terminal observation.
A product mismatch must remain a completed run with mismatch notifications; an execution or cleanup failure must retain its corresponding failed outcome.
Do not manufacture an execution failure merely to obtain a notification.
Verify each eligible participant's personal item, its exact-run destination, denied anonymous and foreign-team access, and access loss under the separately authorized live test scope.
Read/unread writes and membership changes require their own authorized test scope.
Record sanitized counts and outcomes rather than private record contents, session links or credentials, and leave TODO.md's real stored-run item unchecked until this evidence exists.
