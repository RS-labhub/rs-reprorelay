---
name: convex-rbac
description: Implement or review ReproRelay Convex team isolation, membership roles, approvals, audit records, and run leases.
---

# Convex team RBAC
Read `docs/ARCHITECTURE.md` and `src/lib/domain/permissions.ts` before edits.
Use generated Convex types; do not handwrite generated server/API bindings.
Read current Convex docs before changing authentication configuration.

For every public function:
1. Require `ctx.auth.getUserIdentity()`; use its validated `subject`.
2. Load membership from `memberships.by_team_subject`; ignore supplied roles.
3. Check the named permission, then check related target/report/run team ownership.
4. Make state changes and append audit events in the same mutation.
5. Cover unauthenticated, viewer, outsider, forged team/child IDs, stale state and last-owner cases.

Never add a dev authentication bypass, publicly callable seed endpoint, admin-key worker, unscoped list,
or automatic owner assignment based solely on a WorkOS organization claim.
Use `convex-test` with real generated functions to test authorization, not just pure permission helpers.
