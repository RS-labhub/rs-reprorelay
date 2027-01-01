# DocManager notification acceptance run review

The operator selected preparation of a bounded DocManager run on 2027-01-01 after the real notification preflight returned empty inboxes and no issues in the shared team's bounded history.
This is an inert proposal for TODO line 180; no report, request, approval, claim, issue, notification or paid session has been created by preparing it.
The proposed report explicitly labels the deliberate mismatch as a notification-delivery negative control, rather than a DocManager defect.
Only a real browser observation followed by the ordinary authorized terminal mutation can create the prerequisite notification.

## Exact proposed plan

The plan and report draft are included below so this review can be read without private local artifacts.
Local working copies and the validation receipt remain under ignored `artifacts/notification-docmanager-review/`, separate from the original homepage-to-login candidate under `artifacts/docmanager-preflight/`.
The validated plan SHA-256 is `58446411ffb0bea45ae327e4ddc289530a988b0bd6c11d00d79f06c8d2c97441`, computed over the compact JSON returned by the existing portable `buildPlan` validator, encoded as UTF-8 without a trailing newline.
Changing the origin, path, hook or expected text invalidates that review and requires a new immutable run request and independent approval.

```json
{
  "version": 1,
  "origin": "https://docmanager.rohansrma.me",
  "path": "/login",
  "actions": [
    {
      "kind": "assert_text",
      "selector": "[data-testid=\"login-heading\"]",
      "expected": "Welcome back [ReproRelay notification negative control]"
    }
  ]
}
```

The worker implicitly navigates to the exact public `/login` path and performs one text assertion, with no click or form submission.
The previously observed normal heading is `Welcome back`, so the reviewed expectation is deliberately different.
If that difference is actually observed and cleanup succeeds, the truthful outcome is a completed run with an assertion mismatch, not an execution failure or evidence of a product regression.
An absent hook, failed navigation, screenshot error or cleanup failure must retain its actual execution/cleanup outcome; it must never be converted into the planned mismatch.
If the assertion unexpectedly passes, preserve that result and stop without creating another issue-producing attempt.
The portable plan and draft contain no result, status, actor, team, approval or record-ID override.

## Proposed report draft

Title: `Notification acceptance: DocManager negative control`.

Description: Explicit notification-delivery negative control, not a reported DocManager defect.
In a fresh unauthenticated browser, open the approved public `/login` page and compare the `login-heading` test hook with the reviewed deliberately nonmatching expectation.
The previously observed normal heading is `Welcome back`.
Only the real worker may supply the observed assertion result or a truthful execution/cleanup failure.
Do not submit the login form, use credentials, reload, retry, upload the private assertion screenshot or import an earlier diagnostic outcome.
The report author must also request this exact plan, and a different current admin/owner must independently approve it.

## Current blockers and required bindings

| Boundary | Evidence and required next step |
| --- | --- |
| Target hook | The retained 2027-01-01 13:35 UTC local Chrome readiness check rendered `/login` after HTTP 200 but found no supported hook; it did not run this plan. |
| Target installation | An authorized maintainer must separately approve and install `data-testid="login-heading"` on the existing `Welcome back` heading through DocManager's normal process, then verify exactly one visible hook and the normal text. |
| Existing hook proposal | `DOCMANAGER-HOOK-REVIEW.md` documents an inert two-attribute patch at source commit `2a79f7dc59dfb113d84876f281f6bde591dacc77`; this single-page plan requires its login-heading attribute and does not require the homepage link attribute. |
| Team and target | Privately select one existing shared team and its currently enabled approved target for the exact origin; current target registration and suitable independent roles have not been established for this proposal. |
| Requester and author | One configured test identity with current developer-or-higher Convex membership creates the clearly labelled report and requests the exact reviewed plan. |
| Independent approver | The other distinct configured identity must currently be a database admin/owner in that team and must review and approve the stored immutable plan; an account number or WorkOS role claim cannot supply this authority. |
| Worker and installed contract | Confirm the local production-mode broker and its exact-run handoff contract match the installed backend; the current source's optional run-ID claim extension is not established as installed by the earlier notification-only sync. |
| Run selection | The worker pairing must bind the new exact run ID and never fall back to another queued run; do not replace this with an unscoped claim, cancel unrelated jobs or silently install the mixed backend. |
| Admission | Recheck current approval freshness, independent approver authority, target state, available lease, team concurrency and claim quota through the applicable installed contract before a paid attempt. |
| Spend | Both earlier direct DocManager diagnostic allowances are consumed; this is a new proposed allowance, and provider pricing or a currency ceiling has not been established. |

The hook installation, any necessary backend installation, paid attempt and notification state changes require their own explicit approved scopes.
This proposal requests no membership change, target registration, deployment, backend sync, approval renewal or cleanup of existing application records.
If existing roles, registration or installed contracts are unsuitable, leave the proposal blocked and prepare the specific missing action separately.
Readiness or metadata inspection does not authorize installation or execution.

## Proposed bounded execution allowance

| Item | Proposed limit |
| --- | --- |
| Paid creation | One Anchor session-create attempt for this exact stored run; an ambiguous creation response consumes the attempt and cannot trigger a retry. |
| Provider timeout | Request `max_duration: 3` minutes and `idle_timeout: 1` minute, matching the current adapter; this is a provider setting, not a guaranteed invoice ceiling or termination proof. |
| Browser budget | Existing 150,000 ms total browser budget, with 15,000 ms navigation and 5,000 ms locator defaults; the context also has its existing 90,000 ms watchdog. |
| Cleanup and reporting | Existing 25,000 ms worker cleanup allowance and 15,000 ms result-reporting allowance; context/browser teardown shares 5,000 ms and the adapter's session termination has a 15,000 ms deadline. |
| Replay | No reload, action replay, second context/session, automatic reapproval, automatic terminal-write retry or second paid attempt. |
| Network | Fresh unauthenticated public HTTPS context, exact-origin GET/HEAD policy, DNS preflight, blocked cross-origin requests, WebSockets, service workers, popups and downloads; existing application guards are not an infrastructure egress sandbox. |
| Target writes | Zero intentional DocManager writes, credentials, sign-in submissions, uploads, purchases or private-network access. |
| Recording | Anchor recording stays off under the existing worker default; this is not another one-minute recorded diagnostic. |
| Screenshot | The current worker records at most one assertion PNG plus bounded capture metadata under its ignored private local run directory; it does not upload or share the image. |
| Main application mutations | At most one report creation, one run request, one independent approval, one claim and one truthful terminal report, using their normal membership and audit checks. |
| Pairing | One explicit local worker pairing and approval bound to the chosen run, with the existing capability deadline and explicit revocation/expiry behavior. |

The session should terminate as soon as the single assertion and its screenshot finish; there is no minimum one-minute observation requirement in this proposal.
The paid approval must identify the privately selected team, target, stored run, independently reviewed plan digest, requester, approver, worker and accepted provider pricing before either execution opt-in is enabled.
An uncertain claim or terminal response, provider restriction, cleanup failure or account verification requirement stops the affected work for reconciliation without retrying, changing providers or changing the result.
The screenshot is produced only by the fresh unauthenticated target replay; captures, traces, videos and storage-state exports remain disabled for the two signed-in R's ReproRelay test-account contexts.
No automatic evidence upload, image sharing, deletion, proposal generation or verification run is included.

## Notification acceptance after the actual terminal result

The report author and requester must be the same person and the independent approver the other current member, exercising all selected recipient roles with two distinct accounts.
The normal terminal mutation must produce one initially unread notification for each distinct recipient, without historical backfill or manual outcome insertion.
The independently gated `bun run test:live:notifications:delivery` command then rechecks the exact team/run, both current memberships, genuine lifecycle actors/times and one item per recipient before attempting any state change.
Its separately proposed state-change allowance is four successful own-item mutations, read then unread for each recipient, and two cross-recipient calls expected to be denied with `NOT_FOUND`.
Each successful change must survive a real reload, preserve the same single item and leave the other recipient's state unchanged; exact-run links must preserve unread state until explicitly changed.
Do not infer delivery from an empty inbox, infer an execution failure from elapsed time or replay a diagnostic as an approved stored run.
Membership removal/rejoining tests are a separate unapproved scope.

## Preparation evidence

The exact plan has been checked locally with the existing portable validator, and its stable compact-JSON digest and current worker budgets are retained in the ignored review receipt.
This preparation reuses the already recorded target-readiness and real-account preflight evidence; it makes no new target, provider, authentication or backend request.
The original successful homepage-to-login candidate, hook patch, consumed diagnostic-attempt markers, recordings and existing environment files remain untouched.
This is plan and documentation preparation without runtime/browser implementation changes; the previous check/build/browser evidence remains attributed to the earlier implementation, and it is not claimed as a new execution for this proposal.
TODO line 180 remains open until the separately authorized real execution and notification acceptance produce evidence.
