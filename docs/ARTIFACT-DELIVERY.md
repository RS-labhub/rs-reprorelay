# Authenticated worker screenshot delivery

This source implementation supports a deployed SaaS frontend and Convex backend without extending the local execution broker or exporting WorkOS credentials to the worker.
It is locally tested with synthetic files and in-memory Convex storage; backend installation, actual authenticated safe-file delivery and hosted acceptance require separate approval and remain unverified.

## Operator workflow

Configure `NEXT_PUBLIC_APP_URL` to the application origin and `REPRORELAY_ARTIFACT_API_ORIGIN` to the HTTPS `.convex.site` HTTP-action origin for that same application's backend.
The existing `.convex.cloud` client URL is not an HTTP-action origin.
Loopback HTTP is accepted for isolated local tests, while nonlocal HTTP, credentials, paths, query parameters and unexpected HTTPS API hosts are rejected.
No environment file is changed by the command.
The Bun package command uses the existing installed `tsx`/Node operator runtime, matching `factory:once` and its filesystem containment checks.

After a run is genuinely completed and its receipt-backed screenshot exists under the fixed ignored `artifacts/RUN_ID` directory, select exactly one zero-based assertion action:

```sh
bun run artifact:deliver --upload TEAM_ID RUN_ID ZERO_BASED_STEP
```

The interactive command verifies the named receipt and screenshot locally, creates a random in-memory proof and prints a public comparison phrase and approval link.
Open that link in the signed-in application, compare the phrase, team, run, step and prepared-image fingerprint, then explicitly confirm quarantine access.
The page receives only the public selection descriptor, never the proof or screenshot pixels.
Return to the same command and press Enter once to continue; no approval polling or automatic upload occurs.
The command retrieves only its authorized completed plan/result, revalidates the local capture against them, writes the existing durable exclusive submission marker and makes one upload attempt.
PNG container validation strips ancillary metadata and retains the existing 512 KiB and dimension limits; it does not detect sensitive pixels or prove provenance.

After uncertainty or a process restart, use:

```sh
bun run artifact:deliver --reconcile TEAM_ID RUN_ID ZERO_BASED_STEP
```

This reads only the local submitted marker, creates a fresh request for metadata-only access and works even when the screenshot is missing.
Its approved grant cannot retrieve a plan or upload pixels.
An absent record is an observation, not permission to replay: never remove the marker, request another upload for the same attempt or infer that an in-flight mutation failed.
The original worker capability, JWT and grant proof are never persisted or reused for recovery.

## Authorization and atomicity

`artifactDelivery.inspect`, `artifactDelivery.authorize` and `artifactDelivery.revoke` require a verified identity and current database developer-or-higher membership.
Inspection and authorization validate a coherent same-team completed run/report/target, bounded immutable plan and action-aligned result.
Authorization requires both quarantine acknowledgments and stores only the proof hash, exact team/run/step/prepared-byte fingerprint, purpose, original membership ID, subject and fixed ten-minute deadline.
At most 40 grants, including closed and expired grants, may ever be created for a run; repeated authorization cannot extend the deadline, transfer the grant to another actor or replace its selection.
Grant records retain bounded authorization descriptors and audit references; they do not contain bearer proofs, image pixels, storage URLs, local paths or WorkOS credentials.
The original authorizing member can revoke the grant; revocation does not undo already committed evidence.

`POST /worker-artifacts/context`, `/worker-artifacts/upload` and `/worker-artifacts/status` are machine endpoints on the Convex HTTP-action origin.
They accept only the scoped bearer proof, reject browser credential modes and query parameters, expose no CORS permission and sanitize errors.
The upload endpoint validates grant eligibility before buffering pixels, bounds body size and read time, then calls an internal mutation which rechecks the grant, original membership, current permission, active team, expiry and completed-run context atomically.
Internal metadata queries receive a fresh HTTP-action timestamp so cached query results cannot extend grant expiry; the browser and worker cannot supply this internal clock.
Rejoining a team creates a different membership and cannot restore old grant access.
The upload mutation checks the prepared-byte fingerprint, reuses the original atomic artifact deduplication and consumes the grant in the same transaction as quarantine storage and audit.
Concurrent submissions cannot duplicate storage, and a consumed grant rejects another upload.
Remote mutation and audit failures roll back storage, evidence and grant consumption together; transport uncertainty still requires metadata reconciliation instead of a client retry.

Status returns only team/run/step, evidence ID and current quarantine/shared/deleted state, with the existing uploader/admin visibility rules.
The upload grant remains usable for status during its original deadline; after expiry or restart the explicit read-only authorization flow provides fresh scoped status access.
No endpoint claims a run, creates a browser, changes execution results, renews a lease, shares evidence, deletes local files or exposes public download links.

## Independent review and delivery limits

All delivered files retain `source: manual` and start in quarantine.
The existing Evidence section limits quarantined pixels to the current developer-or-higher uploader and admins/owners, then requires a different current admin/owner to review an exact replacement copy and explicitly share it.
The original seven-day remote deadline, lifetime evidence limit, deletion tombstones, expiry enforcement and local receipt containment remain authoritative.
The transport is a narrowly delegated upload permission, not an independent worker identity or cryptographic capture attestation.
Failed-run partial handoff, unreceipted legacy files, automatic delivery, worker dispatch, local deletion and backup guarantees remain separate work.

The backend table/indexes, registered HTTP routes and frontend approval page must be released together from a reviewed checkout through the existing coordinated release process.
Missing backend functions fail closed; a successful frontend build does not install the backend or complete a real storage test.

## Local validation evidence

On 2027-01-01 the final `bun run check` passed lint, both TypeScript projects and all 1,379 tests across 86 files in the shared working tree, and `bun run build` passed with `/app/artifact` generated as an authenticated dynamic route.
All 37 focused contracts in `tests/{convex,unit}/{artifact-delivery,artifact-client,worker-artifact}.test.ts` passed, covering denied identities, exact scope/bytes, revoked/expired/rejoined memberships, concurrent delivery, atomic rollback, bounded grants, quarantine, sharing and metadata recovery.
The combined receipt/client/Convex HTTP contract intentionally loses a committed upload response, blocks another submission, removes the generated local PNG and reconciles with exactly one storage record and one upload audit.
All five `tests/browser/artifact-approval.spec.ts` checks passed in installed Chrome, including keyboard confirmation, uncertain approval, revocation and both-theme 320px captures; inline visual review preserved the existing design and confirmed no document overflow.
A one-off synthetic operator-runtime smoke passed capture, receipt preparation, client delivery and reconciliation with one mocked upload and zero network requests; its generated files and helper script were removed.
The command uses the established `tsx`/Node operator runtime because direct Bun execution on this workstation rejected the guarded capture; no filesystem ownership or containment check was weakened.
Tests used process-local TEMP/TMP under ignored workspace artifacts, and loopback browser/runtime checks required sandbox process permission.
Earlier shared-tree checks encountered concurrent video and retention regressions before their final passing combined run; the single design detector pass reported shared CSS advisories, without new design tokens or a visual redesign in this transport.
Implementation and local validation performed no backend sync, real artifact/account/storage operation, paid execution, deployment, push or external reporting; the later local commit was explicitly requested by the user.

## Isolated commit validation

After preserving the independently committed recovery and recorded-observation work, the exact isolated screenshot-delivery candidate passed clean lint, both TypeScript projects, all 1,203 tests across 76 files, the production build and all five synthetic Chrome artifact-approval checks; unrelated pending dispatcher, spending, retention and replay-video edits remain outside the commit.
These checks use generated files and mocked credentials/storage and do not complete real authenticated storage acceptance or demonstrate that every possible edge case is covered.
