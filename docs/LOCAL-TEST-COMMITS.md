# Local-only test commit ledger

## Scope

The operator approved small commits of existing local tests and their required non-UI implementation on 2026-12-30.
UI components/routes/styles, Convex functions/schema/generated bindings, cloud configuration, dependency changes and tests requiring those pending changes are excluded.
This ledger records isolated validation, not live-service verification or completion of the full application.

Validation starts from an exported committed baseline and adds only each selected group cumulatively, without copying environment files or unrelated working-tree changes.
Existing installed dependencies were copied into the temporary snapshot without an installation or network request; this is not a fresh lockfile-install test.
The shared frontend, build output and occupied fixture ports remain untouched.
An initial junction-based snapshot passed check but failed Turbopack dependency resolution, and a Webpack diagnostic attempt also failed; replacing only the temporary dependency junction with a physical copy allowed the unchanged standard build command to pass.

## 1. Recorded run observation classification

- Files: `src/lib/domain/run-inspection.ts`, `tests/unit/run-inspection.test.ts`.
- Acceptance: distinguish completed matches/mismatches from recorded execution/cleanup/lease failures; withhold malformed or absent results and never interpret running state as completed evidence.
- Focused validation: `bun run test tests/unit/run-inspection.test.ts`, all 10 tests passed.
- Cumulative validation: `bun run check` passed lint, TypeScript and all 51 tests; `bun run build` passed in the physical-dependency snapshot.
- No UI component, backend contract, registration or browser behavior was changed, so no browser suite was needed for this group.

## 2. Bounded terminal-record and summary contracts

- Files: `src/lib/domain/workflow-contracts.ts`, `tests/unit/workflow-contracts.test.ts`.
- Acceptance: enforce exact ordered assertions, bounded plans, terminal-only inputs, distinct recorded failures, consistent summary counts and rejection of credential/authority fields without making verified/applied claims.
- Focused validation: `bun run test tests/unit/workflow-contracts.test.ts`, all 12 tests passed.
- Cumulative validation: `bun run check` passed lint, TypeScript and all 63 tests in the isolated snapshot.
- No workflow registration, UI, backend or browser behavior changed; the final cumulative build is recorded separately below.

## 3. Unregistered deterministic observation workflow

- Files: `src/mastra/workflows/recorded-observation.ts`, `tests/unit/recorded-observation-workflow.test.ts`.
- Acceptance: execute the two schema-bound local Mastra steps, preserve failure distinctions, reject malformed input and leave the application's workflow registration unchanged.
- Focused validation: `bun run test tests/unit/recorded-observation-workflow.test.ts`, all six tests passed, including an actual local workflow run with a fetch tripwire reporting zero calls.
- Cumulative validation: `bun run check` passed lint, TypeScript and all 69 tests in the isolated snapshot.
- No model, durable storage, route, application registration or worker integration was added.

## 4. In-memory worker broker and portable protocol

- Files: `src/lib/domain/worker.ts`, `src/lib/domain/worker-pairing.ts`, `src/lib/factory/worker-broker.ts`, `tests/unit/worker-broker.test.ts`.
- Acceptance: bounded in-memory pairing, team/session binding, single redemption/claim, expiry, revocation, concurrent-call exclusion and no replay after ambiguous results, using injected synthetic sessions and backend operations.
- The pairing file contains only portable schemas and a data type required by the broker, not a screen or application route.
- Focused validation: `bun run test tests/unit/worker-broker.test.ts`, all 27 tests passed.
- Cumulative validation: `bun run check` passed lint, TypeScript and all 96 tests in the isolated snapshot.
- Backend operations remain injected; no WorkOS/Convex adapter, credential endpoint, execution CLI or live authentication was committed or exercised.

## 5. Local HTTP transport boundaries with mocked authentication

- Files: `src/lib/factory/worker-http.ts`, `tests/unit/worker-http.test.ts`.
- Acceptance: reject disabled/hosted/spoofed requests, separate CLI and browser credential modes, require same-origin JSON for browser mutations, bound payloads, sanitize errors and block claims without execution opt-in.
- Tests construct in-memory Request/Response objects with injected synthetic authentication and backend operations; no listener, live route, account or remote request is involved.
- Focused validation: `bun run test tests/unit/worker-http.test.ts`, all 21 tests passed.
- Cumulative validation: `bun run check` passed lint, TypeScript and all 117 tests in the isolated snapshot.
- Application route wiring and real-session pairing remain excluded and unverified.

## 6. Injected local worker client transport

- Files: `src/lib/factory/worker-client.ts`, `tests/unit/worker-client.test.ts`.
- Acceptance: reject remote origins, retain credentials only in memory, suppress provider details, cancel rather than retry lost redemption, enforce request deadlines/response bounds and avoid replay after uncertain claim or terminal responses.
- Focused validation: `bun run test tests/unit/worker-client.test.ts`, all 10 tests passed with an injected mock HTTP function, including five concurrent local regression additions reviewed before staging.
- Cumulative validation: `bun run check` passed lint, TypeScript and all 127 tests in the isolated snapshot.
- Shared source hashes are compared with the tested snapshot before staging; no browser client, live route, backend adapter or execution entry point is included.

## 7. Injected single-shot worker execution

- Files: `src/lib/factory/worker-once.ts`, `tests/unit/worker-once.test.ts`.
- Acceptance: require explicit opt-in, preserve the approved plan, enforce lease/deadline budgets, pass interruption signals, reject malformed results and reconcile uncertain claim/terminal reports without replaying execution.
- Focused validation: `bun run test tests/unit/worker-once.test.ts`, all 16 tests passed, including seven concurrent local regression additions reviewed before copying into the snapshot.
- Cumulative validation: `bun run check` passed lint, TypeScript and all 143 tests across 11 files; `bun run build` passed with worker and Anchor flags false.
- The executor is dependency-injected and tested with mocks; no execution CLI wiring, browser adapter change, paid session, credential handoff or backend installation is included.

## 8. Registered reproduction preflight regression coverage

- File: `tests/unit/workflow.test.ts`; the existing registered workflow implementation is unchanged.
- Acceptance: preserve the exact approved plan, exercise the real validation step, reject private origins/unsafe paths/schema violations and fail a fetch tripwire if any network request is attempted.
- The concurrent test-only extension was reviewed and validated against the selected baseline without importing other working-tree changes.
- Focused validation: `bun run test tests/unit/workflow.test.ts`, all five tests passed with zero fetch calls.
- Final cumulative validation: `bun run check` passed lint, TypeScript and all 147 tests across 11 files; the standard `bun run build` passed again with worker and Anchor flags false.

## First-pass validation boundary

Each group passed its focused test file and the full cumulative snapshot check before staging, and the final standard Turbopack production build passed against the combined selected source.
These 147 tests cover the committed baseline plus the eight selected groups, not the larger mixed working tree or its pending UI/Convex changes.
No selected file changes browser behavior or application route wiring, so browser suites and the backend-dependent pipeline were not run for this commit-only slice.
No UI/Convex/cloud/package/environment changes, private artifacts or session transcripts are staged by this work, and no push, sync, deployment or paid call is authorized by these commits.
Dependency installation reproducibility and the documented Node runtime upgrade remain separate follow-ups.

## 9. Portable report and plan draft validation

- Files: `src/lib/domain/plan-draft.ts`, `src/lib/domain/report-draft.ts`, `tests/unit/plan-draft.test.ts`.
- The operator requested continuation of the remaining completed local-test commits, without pushing or including UI/cloud changes.
- Acceptance: preserve canonical action order, assertion whitespace and independent snapshots; reject unsafe origins/paths/selectors, invalid action counts and report size/selection violations.
- These are portable data validators and tests only, with no React, route, vendor client, backend function or UI component dependency.
- Focused validation: `bun run test tests/unit/plan-draft.test.ts`, all six tests passed.
- Cumulative isolated validation: `bun run check` passed lint, TypeScript and all 153 tests across 12 files.

## 10. Inert proposal text and semantic snapshot contracts

- Files: `src/lib/domain/proposal-review.ts`, `tests/unit/proposal-review.test.ts`.
- Acceptance: bound inert revision/summary/diff data, preserve literal text, expose control characters, compare exact semantic snapshots and withhold malformed observations without claiming patch applicability.
- Focused validation: `bun run test tests/unit/proposal-review.test.ts`, all five tests passed.
- Cumulative isolated validation: `bun run check` passed lint, TypeScript and all 158 tests across 13 files.
- Only portable text/data helpers are included, not proposal UI, Convex review operations, repository access or generation.

## 11. Recorded verification comparison semantics

- Files: `src/lib/domain/verification.ts`, `tests/unit/verification.test.ts`.
- Acceptance: align assertions by immutable action index, require consistent original mismatch/unchanged actions and supplied independent-completion context, reject malformed results and keep pending/cancelled/recorded failure states distinct.
- Focused validation: `bun run test tests/unit/verification.test.ts`, all five tests passed.
- Cumulative isolated validation: `bun run check` passed lint, TypeScript and all 163 tests across 14 files.
- These are pure comparisons of supplied records, not authorization, trusted execution evidence, UI wiring, persistent verification or a live fixed-target run.

## 12. Local invitation transport primitives

- Files: `src/lib/domain/invitation.ts`, `tests/unit/invitation.test.ts`.
- Acceptance: generate/validate bounded synthetic secrets, deterministically digest them and parse only same-origin fragment-only invitation links without query credentials or unrelated paths.
- Focused validation: `bun run test tests/unit/invitation.test.ts`, both tests passed using only local Web Crypto and URL parsing.
- Cumulative isolated validation: `bun run check` passed lint, TypeScript and all 165 tests across 15 files.
- No invitation UI, database functions, memberships, real links, identity provider or cloud operation is included.

## 13. Bounded synthetic PNG container validation

- Files: `src/lib/domain/evidence.ts`, `tests/fixtures/evidence-png.ts`, and only the PNG-validation lines of `tests/unit/evidence.test.ts`.
- Acceptance: preserve bounded supported still-image containers, strip ancillary metadata and reject malformed/checksum-corrupted/oversized/animated/fragmented inputs without decoding pixels or accessing real files.
- Focused validation: `bun run test tests/unit/evidence.test.ts`, all six selected PNG tests passed.
- Cumulative isolated validation: `bun run check` passed lint, TypeScript and all 171 tests across 16 files.
- The permission import and evidence-role test are deliberately not staged because they require the excluded permission/backend changes; the full shared working file is preserved unchanged.
- No Convex storage operation, UI image code, real artifact or cloud operation is included.

## 14. Pure evidence-mask coordinate boundaries

- Files: `src/lib/domain/evidence-redaction.ts` and only the coordinate-validation lines of `tests/unit/evidence-redaction.test.ts`.
- Acceptance: enforce exact integer syntax, bounded image geometry/mask count and in-bounds nonzero rectangles, including trailing-whitespace/line-terminator rejection and exact limits.
- Focused validation: `bun run test tests/unit/evidence-redaction.test.ts`, all 10 selected coordinate tests passed.
- Final cumulative isolated validation: `bun run check` passed lint, TypeScript and all 181 tests across 17 files; the standard `bun run build` passed with worker/Anchor flags false.
- UI image imports, bitmap/canvas helpers and their resource-ownership tests are deliberately not staged; the full shared working file is preserved unchanged.

## Continuation validation boundary

The six continuation commits contain only independently tested portable helpers, their local tests, the synthetic PNG fixture and this ledger.
Selective staging keeps the evidence permission test and UI image tests in their original working files without including their excluded dependencies in committed history.
All committed source/configuration is checked against the isolated tested snapshot, not against the larger mixed working tree.
No browser route or component behavior is wired by these helpers, so browser/pipeline suites were not run for this commit-only continuation.
No UI component/style/route, Convex/backend/auth grant, cloud configuration, dependency manifest/lockfile, private artifact or environment file is committed, and no push, backend sync, live service or paid execution occurred.

## 15. Local in-memory membership contracts against the committed backend

- File: `tests/convex/workspace.test.ts` only.
- Acceptance: require identity, ignore organization/role claims as authority, reflect database role changes/revocation and assign team creation ownership atomically.
- Focused validation: `bun run test tests/convex/workspace.test.ts`, all four tests passed against the unchanged committed Convex source and bindings using `convex-test` synthetic identities and in-memory data.
- Cumulative isolated validation: `bun run check` passed lint, TypeScript and all 185 tests across 18 files.
- No pending Convex schema/function/generated source, UI, cloud setup, real identity or backend call is included or needed by this test-only commit.

## 16. Local access and approved-target authorization contracts

- File: `tests/convex/settings.test.ts` only.
- Acceptance: deny anonymous/nonmember/cross-team access, enforce owner-only membership management and admin/owner target management, protect the last owner, recheck revocation and validate bounded inputs/atomic audits.
- Focused validation: `bun run test tests/convex/settings.test.ts`, all five tests passed against the unchanged committed backend in the synthetic in-memory harness.
- Cumulative isolated validation: `bun run check` passed lint, TypeScript and all 190 tests across 19 files.
- The test name describes the operation contracts, not committed settings UI; no application or backend source change, authorization grant, registered real target or remote service is included.

## 17. Local report intake and immutable-plan contracts

- File: `tests/convex/report-intake.test.ts` only.
- Acceptance: deny anonymous/nonmember/viewer writes and cross-team child access, recheck disabled targets and current membership, reject invalid bounded input without writes/audits, preserve exact ordered awaiting-approval plans and keep report text inert.
- Focused validation on 2026-12-30: `bun run test tests/convex/report-intake.test.ts`, all five tests passed against the unchanged committed backend and generated bindings with synthetic in-memory identities and records.
- Cumulative isolated validation: `bun run check` passed lint, application TypeScript and all 195 tests across 20 files; the standard `bun run build` passed with worker/Anchor flags false and Next.js telemetry disabled.
- Validation used a fresh export of `6a85219` plus only this test file, with dependencies copied from the previous local validation snapshot rather than installed; no private environment files, shared build output or frontend/fixture ports were used.
- No browser behavior changed, so browser/pipeline suites were not rerun; the other uncommitted tests still require separately scoped pending implementation and are not represented by this result.
- Only this test and ledger are selected for the commit; no UI/backend/schema/bindings, environment/configuration, dependency manifest/lockfile, private artifact or transcript is included, and no push, backend sync, live-service mutation, paid execution or deployment was performed.

## 18. Portable account display-name contracts

- Files: `src/lib/domain/display-name.ts`, `tests/unit/display-name.test.ts`.
- Acceptance: preserve complete supplied names without truncation or invented parts, normalize whitespace, handle missing name parts and use a neutral fallback when no name is available.
- Focused validation on 2026-12-30: `bun run test tests/unit/display-name.test.ts`, all three tests passed.
- Cumulative isolated validation: `bun run check` passed lint, application TypeScript and all 198 tests across 21 files; standard `bun run build` passed with worker/Anchor flags false and Next.js telemetry disabled.
- The owned environment-free snapshot was refreshed from `45d33f8` before adding only this existing portable helper and test; dependencies were reused without installation, and no shared build output or frontend/fixture port was used.
- No React component, account lookup, route, UI wiring or browser behavior is included, so browser/pipeline suites were not rerun; the supplied names in these tests are synthetic.

## 19. Pure inert proposal-draft boundary

- Files: `src/lib/domain/proposal-draft.ts`, `tests/unit/proposal-draft.test.ts`.
- Acceptance: bind exact supplied context and original text, validate completed recorded evidence, reject unsupported paths/revisions/aliases/authority fields/no-op edits and enforce per-file/aggregate UTF-8 byte, line and file-count budgets without accessing or changing a repository.
- Focused validation on 2026-12-30: `bun run test tests/unit/proposal-draft.test.ts`, all 42 synthetic cases passed.
- Final cumulative isolated validation: `bun run check` passed lint, application TypeScript and all 240 tests across 22 files; standard `bun run build` passed with worker/Anchor flags false and Next.js telemetry disabled.
- The first cumulative check passed lint/TypeScript and 238 tests but two existing Convex tests exceeded their unchanged five-second deadlines; one unchanged full-check rerun passed all 240 before the passing build, with no assertion, configuration, timeout or source changes.
- The owned snapshot was refreshed from `ee83fd8` before adding only this existing helper/test, reusing dependencies without installation or private environment files; shared build output, frontend/fixture ports and other sessions' authorization/worker-artifact/run-safeguard/P2 work were untouched.
- This pure validator is not wired into any workflow, route, UI, worker or backend; it establishes supplied-data consistency, not repository provenance, generation, authorization, application or a verified fix, and browser/pipeline suites were not rerun because browser behavior did not change.
