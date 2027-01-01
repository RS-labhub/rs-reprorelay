# Coordinated frontend and backend releases

Notifications are application infrastructure installed by the release process, with no per-user setup or browser-triggered deployment.
The hosted build must finish the matching Convex rollout and notification readiness checks before the hosting provider publishes the frontend.
The existing development notification installation is complete; production hosting and production credentials still require their separately approved release configuration.

## Configure the hosting build once

Use Node 22.22+ or a supported 24 LTS runtime and Bun, install the existing locked dependencies with Bun, and set the hosting build command to `bun run release:build`.
For an approved release, supply `REPRORELAY_RELEASE_APPROVED=true`, a server-only deployment-scoped `CONVEX_DEPLOY_KEY`, and the intended `NEXT_PUBLIC_CONVEX_URL` in the hosting environment.
The deploy key needs permission to deploy and read function metadata on that exact deployment; it must never use a `NEXT_PUBLIC_` name, enter client bundles or be supplied by an application user.
The release target also needs its existing WorkOS backend environment configuration and the frontend's matching authentication configuration and redirects.
Worker screenshot delivery also needs `REPRORELAY_ARTIFACT_API_ORIGIN` on the operator machine, pointing at the matching backend's `.convex.site` HTTPS origin; release the `artifactGrants` table/indexes, `artifactDelivery` functions, HTTP-action routes and `/app/artifact` page together, then separately verify a genuinely authorized safe-file handoff as described in `ARTIFACT-DELIVERY.md`.
These are operator-controlled hosting secrets and application configuration, not visitor setup steps.
Do not point production at the development backend or run a release from an unreviewed mixed working tree.

## What the build enforces

The release command validates the explicit approval and configured target before it can deploy.
It reads the selected backend metadata and rejects a mismatch with the frontend's intended backend.
It then runs the installed Convex CLI deployment with strict typechecking and `bun run build`, injecting that deployment's URL as `NEXT_PUBLIC_CONVEX_URL` through the documented `--cmd-url-env-var-name` option.
The CLI builds the frontend and installs the same release's functions, indexes and schema, including the notifications table and terminal-run notification transitions.
After deployment, the command rereads the backend metadata and verifies that `notifications.list` and `notifications.setRead` are public functions with the expected query/mutation kinds and required team/notification/read argument validators.
Missing functions, changed contracts, mismatched backends, failed builds or deployment errors produce a nonzero exit and stop frontend publication; provider restrictions stop the operation without an application-level retry.
The host publishes the frontend only after this entire command succeeds.
The exact release is not atomic across frontend and backend infrastructure, so backend changes must remain compatible with the previously published frontend until the host completes publication.

Known hosted environments reject a standalone `bun run build` and name the coordinated command instead, preventing an accidental frontend-only release path.
This guard recognizes Vercel, Netlify and Cloudflare Pages; another host should set `REPRORELAY_HOSTED_BUILD=true` to enforce the same check.
Ordinary local and CI validation builds stay available without deploying any backend.
`REPRORELAY_RELEASE_BUILD` is an internal child-process marker used by the release command, not a hosting setting to use as a bypass.

## Validate the result

Run local unit/Convex and browser regressions before approving a release.
After an approved deployment, verify normal sign-in, an authorized inbox read, an anonymous denial and a real nonmember denial on the hosted URL.
The local `tests/live/notifications.mjs` helper uses the two existing configured test accounts, blocks application writes, disables private captures and tests installed development reads, reload and mobile UI only; it must be adapted and separately approved before hosted use.
An empty inbox is a valid installed state and does not establish issue delivery, deduplication or persisted read/unread writes.
Real delivery requires an actual independently approved issue-producing run and separate execution authorization; no historical outcome should be fabricated or backfilled to make this acceptance pass.
Record the actual outcomes in TODO.md and the build log, keeping installation, live reads, delivery and hosted production acceptance separate.

## Failure and recovery

If backend deployment fails, keep the previously published frontend and inspect the sanitized failed stage before another approved operation.
If deployment succeeds but readiness fails, block frontend publication and reconcile the installed contracts against the reviewed release before retrying.
If frontend publication fails after a successful backend rollout, the previous frontend remains served and depends on the backward-compatibility requirement above.
Do not reset tables, delete notifications or roll back schema automatically as a response to a release failure.
