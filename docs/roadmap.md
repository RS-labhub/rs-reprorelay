# Next vertical slices

Track implementation status and validation evidence in [`../TODO.md`](../TODO.md), following the required update workflow in `instructions.md`.

## 1. Design the team cockpit with Impeccable
Confirmed product context lives in PRODUCT.md. Use the installed skill's new-work flow and user-selected direction; build an operate-mode interface, not a marketing landing page. Save DESIGN.md only after that decision.

Acceptance: sign-in, real team switcher, honest empty states, create report/plan, keyboard-accessible approval queue, clear permission-denied states, narrow-screen layout. Mount TeamDataProvider and wait for Convex auth before querying.

## 2. Live reproduction handoff
Authenticated CLI handoff without token-export endpoints, real target permission verification, quota/rate-limit component, small streaming event timeline, protected artifact upload/download, redaction and retention. Paid smoke test only after approval.

Acceptance: a real independently approved run terminates its Anchor session on success and failure; reproduced and fixed runs compare the same assertions without invented evidence.

## 3. Proposal workbench
Choose an explicit model/provider, add durable orchestration and an isolated read-only repository snapshot at a base commit. Generate inert diffs with file/path and size constraints, require a separate reviewer, never apply automatically.

Acceptance: proposal cites completed run evidence and the exact base commit; untrusted reports cannot grant tools; rejected proposals have no repository effects. Any code application needs a separate approved execution design.

## 4. Submission
Owner-authorized first commit and GitHub remote, deployment decision, public build log, <=3-minute demo, and manual Build Break submission.
Initialization does not authorize any of those operations.
Mastra can remain in the local worker or run server-side in an approved deployment; see `ARCHITECTURE.md` for the boundaries and `TODO.md` for the separate hosting milestones.
