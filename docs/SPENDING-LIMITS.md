# Shared lifetime team spending limit

On 2027-01-01, the operator selected one $5 USD lifetime allowance per team, shared by all members.
There are no per-member allowances, automatic resets, refunds, or owner overrides.
The implementation is local source until a separately approved Convex installation and authenticated acceptance test.

## Admission and accounting

`src/lib/domain/spending.ts` fixes the allowance at 5,000,000 integer microdollars, where 1,000,000 microdollars equals $1 USD.
New teams start with `teams.spendingReservedMicros: 0`; a missing, negative, fractional, nonfinite or over-limit counter blocks claims.
`runs.claimNext` updates that counter, stores the immutable `runs.spendingReservation` and appends the existing claim audit in one Convex mutation.
Exact and generic operator claims, and any dispatcher that uses `runs.claimNext`, share this gate after current identity and database membership authorization.
Insufficient funds leave the run queued without occupying a worker, incrementing its claims, or creating a claim audit.
Concurrent claims cannot exceed the remaining balance because they read and write the same team document in the transaction.
The exact remaining balance may be consumed; the next unaffordable run is refused.

Reservations remain charged after completion, assertion mismatch, validation or execution failure, cleanup failure, recorded expiry, worker interruption and uncertain responses.
Leaving, rejoining, role changes, elapsed leases and the existing rolling claim window never replenish the allowance.
No public mutation accepts a price, budget override or counter reset.
`runs.spending` exposes only the authorized team's currency, cap, reserved amount and remaining amount, with null amounts when reconciliation is required.
`runs.execution` includes advisory budget blockers; the claim mutation rechecks current balance and pricing with its authoritative clock.

## Private pricing configuration

Set `REPRORELAY_EXECUTION_PRICE` in the Convex deployment environment only after an operator verifies a conservative maximum charge for the current provider account and execution profile.
The optional declaration lets an unconfigured backend load, while missing or invalid pricing disables claims.
The value is a strict JSON object with exactly these properties:

| Property | Meaning |
| --- | --- |
| `profile` | Exactly `anchor-session-v1` |
| `maximumCostMicros` | Positive safe integer upper bound for one whole run in USD microdollars |
| `expiresAt` | Positive integer UTC Unix timestamp in milliseconds after which pricing is refused |

This profile represents one Anchor session with a three-minute provider maximum, provider recording disabled, and no model calls, matching the production runner.
Include all applicable session fees, rounding, minimum charges and other billable features for the entire session, including ambiguous creation and cleanup failure.
Use an upper bound, not an average estimate; new paid features require a new reviewed profile and reservation policy.
There is no invented provider rate, free-execution fallback, runtime billing lookup, or paid verification call.
Refreshing pricing changes future admission costs without refunding existing reservations.
`tests/fixtures/execution-price.ts` supplies synthetic test pricing only, never a production default.

This caps admitted reservations under a reviewed maximum, not an invoice independently of provider behavior or pricing accuracy.
Real systems also configure provider account spending limits, billing reconciliation and alerts, because calls outside this path and incorrect bounds cannot be capped by an application counter.
Each new team receives its own allowance; this is not an application-wide cap or protection against creating multiple teams.
Paid models, diagnostics, storage and hosting outside the bounded profile are not covered.

## Existing teams and installation

Legacy teams without a counter remain blocked; the application never assumes earlier executions were free.
A separately approved migration must reconcile historical use before initializing that counter, retaining the full allowance as consumed when prior cost cannot be bounded safely.
Backend installation, setting live pricing, historical reconciliation, authenticated verification and enabling execution require their own authorized scope.
Local tests and frontend builds do not install these rules or authorize spending.

## Public repository practice

Enforcement source, schemas, tests, documentation and the fixed $5 policy can be committed after review.
The policy may be public because Convex enforces it without trusting client-supplied amounts, roles or overrides.
Keep provider credentials, filled environment files, account-specific pricing values, live budget records and evidence out of Git.
Existing ignores cover `.env*`, `artifacts/`, `test-results/` and `playwright-report/`; this change adds no filled environment file or live data export.
Committing or publishing enforcement source does not install backend rules or authorize paid execution.

## Evidence

`tests/convex/spending.test.ts` covers shared spending, exhaustion, unavailable pricing, corrupt balances, authorization, no refunds or resets, team isolation, contention, rollback, authoritative expiry, one-microdollar rounding and immutable reservations after lost responses.
The missing-pricing and increased-cost cases failed against the original implementation by successfully claiming runs before the gate was added.
`tests/browser/run-execution.spec.ts` adds budget and pricing explanations with execution handoff controls withheld.
Final command outcomes are recorded in `TODO.md` and `hackathon.md` after verification.

The spending-only commit candidate passed all 43 spending cases, the full 1,095-test check with lint and both TypeScript projects, the production build, all 33 Chrome handoff checks and all nine local pipeline cases including teardown.
These are local synthetic results; they do not establish complete coverage of every possible failure or verified provider invoices.
