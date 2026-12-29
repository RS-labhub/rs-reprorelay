# Architecture: a review-gated software factory

## Foundation boundaries
Next.js provides local HTTP entry points and WorkOS redirects. Convex owns shared state.
The local operator runs a single-shot worker with a user-scoped WorkOS bearer token.
The worker never holds a Convex deploy/admin key and cannot bypass membership checks.
Mastra builds deterministic reproduction plans; no model calls are needed in this slice.
Entire records development sessions through its generated OpenCode plugin, not through an invented application API.

## Mastra: local today, deployable server-side
Mastra is not restricted to local development and does not require an LLM for deterministic workflows.
Today `scripts/factory-once.ts` invokes the registered workflow in `src/mastra/index.ts` to validate an already-approved plan; browser execution happens afterward, outside Mastra retries.
There is no deployed Mastra endpoint or hosted worker in this foundation.

For a future approved deployment, short workflows can run server-side alongside Next.js, or the application can call a secured Mastra service running in a Node.js-compatible environment, including Mastra Platform or self-managed infrastructure.
Long browser runs should use an explicitly triggered worker/service with appropriate execution time limits rather than depend on a short-lived web request or a visitor keeping a page open.
A deployed frontend can also keep the current local operator worker; hosting the UI does not require hosting browser execution.

Convex remains the authority for memberships, independent approvals, immutable plans, leases, and application run state regardless of where Mastra executes.
If workflows need restart-safe suspension/resumption or shared state across instances, configure a supported durable Mastra storage adapter for runtime snapshots; this does not replace Convex authorization or grant permission to retry browser side effects.
Hosted execution needs an approved worker identity and credential lifecycle, protected artifacts, network isolation, cleanup/reconciliation, spending controls, and explicit deployment approval.
Model-backed planning and proposal generation are later opt-in capabilities, not requirements for deploying the existing deterministic workflow.

Documentation basis: the installed Mastra guides at `node_modules/@mastra/core/dist/docs/references/docs-server-overview.md`, `integrations-frameworks-next-js.md`, and `docs-storage.md` describe Node.js-compatible deployment, direct server-side Next.js integration, and persistent workflow storage respectively.
Implementation and hosted-verification milestones are tracked separately in `TODO.md`.

## Data graph
`teams → memberships / targets / reports → runs → events / patchProposals`
Each child is anchored to a team. Queries use team-scoped indexes; looking up a report or run first
still requires membership of its team. Targets are exact origins registered by admins/owners;
arbitrary client URLs do not become executable targets.

## Roles
| Operation | viewer | developer | admin | owner |
| --- | --- | --- | --- | --- |
| Read team reports, events, proposals | yes | yes | yes | yes |
| Submit reports, queue/execute approved plans | no | yes | yes | yes |
| Approve runs and review patch proposals | no | no | yes | yes |
| Register/disable approved targets | no | no | yes | yes |
| Change membership | no | no | no | yes |

Team creation atomically makes its authenticated creator the owner. The last owner cannot be demoted.
An owner grants membership by known WorkOS subject in this slice; email invitations/WorkOS webhooks are future work.
No public function accepts an arbitrary author/actor identity as authority.

## Run lifecycle
`awaiting_approval → queued → running → completed | failed`
`awaiting_approval | queued → cancelled`
Approvals bind to an immutable plan stored on the run. An admin other than the requester approves it.
The target must still be enabled when approved, claimed, and completed. An atomic claim grants a short-lived
lease to the claiming subject; only that subject can complete the run while the lease is valid.
Expired claims are not automatically retried (external browser operations are not exactly-once).
Mark expired runs failed and request a new approved run after checking vendor sessions.

## Browser boundary
Plans contain only navigate, click, and assert-text steps; small limits on selectors, text, and number of steps. Anchor creates a bounded session; Playwright connects via CDP. Target-origin routing rejects cross-origin requests, cross-origin redirects, WebSockets, popups, service workers, non-HTTPS and syntactically private-network targets.
A local DNS preflight also rejects non-public resolved addresses, but is not a remote-browser network sandbox. Only GET/HEAD transport is allowed in this slice; mutating forms/API calls are deliberately blocked. Local fixture tests are a separate explicit adapter against loopback only. No tunneling/provisioning happens automatically. Sessions are deleted in finally; cleanup failures surface as failures, never silent success. Do not log provider responses/CDP URLs. Production readiness still requires infrastructure-level egress policies, DNS-rebinding defenses and per-team spending controls; application URL validation alone is not sufficient.

## Evidence and proposals
The worker records bounded assertion outcomes. Screenshots stay under ignored `artifacts/<runId>/` locally;
they are not public share links. Member-only artifact upload, redaction/retention, recording integration, and
reliable session orphan recovery are later slices. No automated screenshot sharing is permitted.
Patch proposals are inert text with base commit and evidence run; admins approve/reject and cannot auto-apply them. A worker's result is an attributable observation, not a cryptographic attestation.

## App surfaces
The foundation exposes JSON status/health and auth endpoints; the designed dashboard is not implemented yet.
Impeccable is installed, PRODUCT.md is confirmed, and visual direction selection is the next UI gate.
No fake team data or cloud-connected indicators are shown as real.
