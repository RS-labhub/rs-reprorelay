# Security boundaries and remaining work

## Implemented foundation controls
- WorkOS JWT authentication plus database-backed Convex permissions on every public team operation.
- Team-scoped indexes, related-document ownership checks, explicit role grants, atomic owner creation and last-owner protection.
- Human-approved immutable plans, independent approvers, current approver authority checked before claim.
- Atomic queue claim, claimant-only completion, finite leases and explicit expiry instead of blind retries.
- Test-target permission attestation and exact-origin validation. DNS preflight rejects non-public addresses locally.
- Stable test-ID selectors, at least one assertion, bounded input sizes and action counts. No arbitrary JS or shell.
- Browser GET/HEAD requests only; same-origin routing; blocked service workers, WebSockets and popups; cancelled downloads.
- Vendor time limits, explicit spend opt-in, no automatic create retry, and always-attempted cleanup.
- Private local screenshots and no raw observed DOM text, CDP links or provider errors in Convex results.
- Session-based server operations use user tokens, not deployment keys. Mutating workspace/sign-out routes require a matching Origin.
- Patch proposals remain inert. No code-apply/merge/deploy/command execution tool is registered.

## Not production-ready yet
1. Local DNS checks do not bind remote Anchor resolution. Add enforced network egress and rebinding protection.
2. Browser routes are not a strong sandbox for hostile content or browser vulnerabilities. Test only trusted authorized apps.
3. Revoking a member or disabling a target blocks subsequent DB transitions, but does not immediately interrupt an already-running cloud browser.
4. Add per-team quotas, spend limits, rate limiting, approval expiry, target ownership challenges and concurrency budgets.
5. A worker can report fabricated outcomes; claims identify an actor, not trusted execution. Add independent runner verification if required.
6. Unknown session-create responses/timeouts can leave an orphan session even if no ID was received. Add vendor reconciliation and cleanup jobs before unattended execution; finite vendor timeout is the current backstop.
7. Screenshots may contain secrets or PII. Shared artifact delivery, server-side redaction, encryption/retention and deletion need implementation.
8. Team membership is managed by known subject in this slice, not a complete invite/acceptance/workos-webhook lifecycle.
9. Worker token refresh and isolated execution identity are not built. Do not use personal long-lived credentials or admin keys.
10. Durable Mastra workflow storage, model usage budgets and isolated patch workspaces are deferred. The current step is local validation only.

Do not describe this foundation as an autonomous production repair system. Ask before any external security report, telemetry upload, paid test, tunnel, deployment, Git push or session transcript publication.
