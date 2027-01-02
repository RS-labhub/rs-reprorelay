# Billing visibility

The selected-team overview at `/app` shows Current expenses, with reserved run costs, remaining allowance and the lifetime allowance from the existing `runs.spending` query.
View billing in Settings opens Billing in the shared settings navigation, also available from account settings when a team is selected; its reloadable URL is `/app?team=<teamId>&tab=billing`.
Billing retains the summary and adds the complete paginated reservation history with exact-run inspection.
This extends the approved Evidence Workspace design using its existing panels, structured rows, fonts, themes and controls.

## Meaning of the amounts

The current execution policy reserves a reviewed maximum when a worker claims a run against a shared $5 USD lifetime team allowance.
These records describe reservations, not provider invoices, settled charges, subscriptions or account credits.
Failed and expired runs retain their reservations, and the allowance does not reset each month.
An unknown legacy balance stays unavailable and requires reconciliation rather than becoming zero; a zero balance means no reserved costs, and a fully reserved allowance has a separate exhausted state.
Amounts retain up to six decimal places so a positive micro-dollar reservation is never rounded to zero.
Per-run records may not account for a reconciled historical balance, so the history does not manufacture a matching total from the current page.

## Query and authorization

`runs.spendingHistory` checks authenticated identity and current Convex database membership before each page, using the existing read permission for all four roles.
Its `runs.by_team` index pages through at most 25 requests at a time, with fixed row and byte limits, and returns only requests with recorded reservations.
Pages can contain no reservations while older requests remain; Older requests stays available until the backend reports the end, and Previous page traverses the cursor stack.
Ordering is explicitly by newest run request, rather than implying that requests and claims happened in the same order.
Report and target labels are returned only when both records belong to the requested team and their relationship matches; unavailable joins keep the team's reservation amount while withholding joined labels.
The query omits plans, expected text, identities, browser URLs and provider payloads, and invalid persisted amounts or timestamps become unavailable values.
No client-supplied role, balance, limit or cost changes authorization or spending admission.

The summary subscribes only to `runs.spending`; the history subscription starts in Billing.
Team, role and current-subject changes remount the connected settings and discard pagination, while the existing workspace session, membership and connection gates unmount obsolete team content.
Missing or failed queries hide prior amounts or rows and show sanitized recovery guidance; history failure does not discard a separately confirmed balance.
Workspace write locks also disable history pagination, run inspection, the overview link and sidebar changes.
The new surface performs reads and navigation only.

## Installation and verification

The existing balance query is already part of the previously installed development backend.
The operator-approved development sync on 2027-01-02 installed the new `runs.spendingHistory` function and `runs.by_team` index at 12:09:12 UTC, using one-shot strict typechecking and analyzed code generation.
Fresh function metadata at 12:10:11 UTC confirmed the frontend-matched development backend exposes all 101 source-defined named functions and three HTTP routes, with the billing history query's expected public visibility, team/cursor arguments and return shape.
Environment files and source inputs stayed unchanged, and sanitized receipts are retained under ignored `artifacts/billing-sync-{preflight,receipt,verification}.json`.
Reopen Billing or reload `/app` after installation to retry its previously missing read.
Post-sync `bun run check` passed lint, both TypeScript projects and all 1,462 tests across 89 files, and `bun run build` passed.
No payment configuration, price change, historical spending reconciliation, worker start or paid session was performed by the sync.

Local validation and the separate installation milestone are recorded in `TODO.md`.
Reusable coverage lives in `tests/convex/billing.test.ts`, `tests/browser/billing.spec.ts`, `tests/fixtures/billing.tsx` and `playwright.billing.config.ts`.
Run the browser checks with `bunx --no-install playwright test --config playwright.billing.config.ts`; all fixture amounts, identities and records are synthetic.

On 2027-01-02, final `bun run check` passed lint, both TypeScript projects and 1,462 tests across 89 files in the shared working tree, including all four new billing query contracts.
`bun run build` passed optimized compilation, TypeScript and route generation.
The 158 selected browser cases have passing evidence across an initial 153-pass run, a corrected 23-case billing/first-visit run and a two-case anonymous-route/static-mark run, including all 12 billing tests.
The initial five failures were three stale report-navigation expectations from the earlier removal of Back to reports and two checks whose local production app server was absent from the first focused configuration; expectations now use Reports navigation, Discard draft and current unavailable copy, and the focused configuration starts the required loopback app server with execution disabled.
Both-theme 1440/1024/390/320px keyboard/overflow checks passed, and final desktop/mobile overview and Billing captures were reviewed inline with a ship verdict scoped to this extension.
The single detector pass reported existing shared-stylesheet advisories, with no finding in the new billing components or seven added style rules; the extension preserves DESIGN.md and its sidecar.
Those implementation tests establish local synthetic and mocked behavior; the later approved installation above resolves the missing-function prerequisite without demonstrating real billing records or authenticated history acceptance.
